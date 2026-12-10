using System.Security.Claims;
using System.Security.Cryptography;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Threading.RateLimiting;
using HomeFood.Contracts;
using HomeFood.Data;
using HomeFood.Models;
using HomeFood.Services;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
builder.Logging.ClearProviders();
builder.Logging.AddConsole();

const int PasswordResetCodeLifetimeMinutes = 10;
const int MaxPasswordResetCodeAttempts = 5;
const string PasswordResetRequestMessage = "If an account exists for those details, we sent a 6-digit verification code.";

var databaseDirectory = Path.Combine(builder.Environment.ContentRootPath, "App_Data");
Directory.CreateDirectory(databaseDirectory);
var dataProtectionDirectory = Path.Combine(databaseDirectory, "DataProtectionKeys");
Directory.CreateDirectory(dataProtectionDirectory);

var connectionString = builder.Configuration.GetConnectionString("HomeFoodDatabase")
  ?? $"Data Source={Path.Combine(databaseDirectory, "homefood.db")}";

builder.Services.AddDbContext<HomeFoodDbContext>(options =>
  options.UseMySql(connectionString, ServerVersion.AutoDetect(connectionString)));
builder.Services.AddScoped<IPasswordHasher<AppUser>, PasswordHasher<AppUser>>();
builder.Services.AddScoped<IPasswordHasher<PasswordResetOtp>, PasswordHasher<PasswordResetOtp>>();
builder.Services.Configure<SmtpOptions>(builder.Configuration.GetSection(SmtpOptions.SectionName));
builder.Services.AddSingleton<IPasswordResetEmailSender, PasswordResetEmailSender>();
builder.Services.Configure<SmsOptions>(builder.Configuration.GetSection(SmsOptions.SectionName));
builder.Services.AddSingleton<IPasswordResetSmsSender, PasswordResetSmsSender>();
builder.Services
  .AddDataProtection()
  .SetApplicationName("KeerthansHomeFood")
  .PersistKeysToDbContext<HomeFoodDbContext>();

builder.Services.AddAntiforgery(options => options.HeaderName = "X-CSRF-TOKEN");

var googleClientId = builder.Configuration["Authentication:Google:ClientId"];
var googleClientSecret = builder.Configuration["Authentication:Google:ClientSecret"];
var googleConfigured = !string.IsNullOrWhiteSpace(googleClientId) && !string.IsNullOrWhiteSpace(googleClientSecret);
var facebookAppId = builder.Configuration["Authentication:Facebook:AppId"];
var facebookAppSecret = builder.Configuration["Authentication:Facebook:AppSecret"];
var facebookConfigured = !string.IsNullOrWhiteSpace(facebookAppId) && !string.IsNullOrWhiteSpace(facebookAppSecret);

var authentication = builder.Services
  .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
  .AddCookie(options =>
  {
    options.Cookie.Name = "HomeFood.Auth";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Lax;
    options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
      ? CookieSecurePolicy.SameAsRequest
      : CookieSecurePolicy.Always;
    options.ExpireTimeSpan = TimeSpan.FromDays(7);
    options.SlidingExpiration = true;
    options.LoginPath = "/login.html";
    options.Events.OnRedirectToLogin = context =>
    {
      if (context.Request.Path.StartsWithSegments("/api"))
      {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Task.CompletedTask;
      }

      context.Response.Redirect(context.RedirectUri);
      return Task.CompletedTask;
    };
  })
  .AddCookie("GoogleExternal", options =>
  {
    options.Cookie.Name = "HomeFood.GoogleExternal";
    options.ExpireTimeSpan = TimeSpan.FromMinutes(5);
  })
  .AddCookie("FacebookExternal", options =>
  {
    options.Cookie.Name = "HomeFood.FacebookExternal";
    options.ExpireTimeSpan = TimeSpan.FromMinutes(5);
  });

if (googleConfigured)
{
  authentication.AddGoogle(options =>
  {
    options.ClientId = googleClientId!;
    options.ClientSecret = googleClientSecret!;
    options.SignInScheme = "GoogleExternal";
    options.ClaimActions.MapJsonKey("google_email_verified", "email_verified");
    options.Events.OnRemoteFailure = context =>
    {
      var requested = context.Properties?.Items.TryGetValue("returnUrl", out var value) == true ? value : null;
      context.Response.Redirect($"/login.html?googleError=failed&returnUrl={Uri.EscapeDataString(SafeSignInReturnUrl(requested))}");
      context.HandleResponse();
      return Task.CompletedTask;
    };
  });
}

if (facebookConfigured)
{
  authentication.AddOAuth("Facebook", options =>
  {
    options.ClientId = facebookAppId!;
    options.ClientSecret = facebookAppSecret!;
    options.SignInScheme = "FacebookExternal";
    options.CallbackPath = "/signin-facebook";
    options.AuthorizationEndpoint = "https://www.facebook.com/dialog/oauth";
    options.TokenEndpoint = "https://graph.facebook.com/oauth/access_token";
    options.UserInformationEndpoint = "https://graph.facebook.com/me?fields=id,name,email";
    options.Scope.Add("email");
    options.ClaimActions.MapJsonKey(ClaimTypes.NameIdentifier, "id");
    options.ClaimActions.MapJsonKey(ClaimTypes.Name, "name");
    options.ClaimActions.MapJsonKey(ClaimTypes.Email, "email");
    options.Events.OnCreatingTicket = async context =>
    {
      var proof = Convert.ToHexString(HMACSHA256.HashData(
        System.Text.Encoding.UTF8.GetBytes(context.Options.ClientSecret),
        System.Text.Encoding.UTF8.GetBytes(context.AccessToken!))).ToLowerInvariant();
      using var request = new HttpRequestMessage(HttpMethod.Get, $"{context.Options.UserInformationEndpoint}&appsecret_proof={proof}");
      request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", context.AccessToken);
      using var response = await context.Backchannel.SendAsync(request, context.HttpContext.RequestAborted);
      response.EnsureSuccessStatusCode();
      using var payload = JsonDocument.Parse(await response.Content.ReadAsStringAsync(context.HttpContext.RequestAborted));
      context.RunClaimActions(payload.RootElement);
    };
    options.Events.OnRemoteFailure = context =>
    {
      var requested = context.Properties?.Items.TryGetValue("returnUrl", out var value) == true ? value : null;
      context.Response.Redirect($"/login.html?facebookError=failed&returnUrl={Uri.EscapeDataString(SafeSignInReturnUrl(requested))}");
      context.HandleResponse();
      return Task.CompletedTask;
    };
  });
}

builder.Services.AddAuthorization();

builder.Services.AddRateLimiter(options =>
{
  options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
  options.AddPolicy("customer-assistant", httpContext =>
    RateLimitPartition.GetFixedWindowLimiter(
      $"assistant:{httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown"}",
      _ => new FixedWindowRateLimiterOptions
      {
        PermitLimit = 5,
        Window = TimeSpan.FromMinutes(1),
        QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
        QueueLimit = 0,
        AutoReplenishment = true,
      }));
  options.AddPolicy("authentication", httpContext =>
    RateLimitPartition.GetFixedWindowLimiter(
      httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
      _ => new FixedWindowRateLimiterOptions
      {
        PermitLimit = 10,
        Window = TimeSpan.FromMinutes(1),
        QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
        QueueLimit = 0,
        AutoReplenishment = true,
      }));
  options.AddPolicy("orders", httpContext =>
    RateLimitPartition.GetFixedWindowLimiter(
      $"orders:{httpContext.User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown"}",
      _ => new FixedWindowRateLimiterOptions
      {
        PermitLimit = 20,
        Window = TimeSpan.FromMinutes(1),
        QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
        QueueLimit = 0,
        AutoReplenishment = true,
      }));
  options.AddPolicy("password-reset-request", httpContext =>
    RateLimitPartition.GetFixedWindowLimiter(
      $"password-reset-request:{httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown"}",
      _ => new FixedWindowRateLimiterOptions
      {
        PermitLimit = 3,
        Window = TimeSpan.FromMinutes(15),
        QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
        QueueLimit = 0,
        AutoReplenishment = true,
      }));
  options.AddPolicy("password-reset-confirm", httpContext =>
    RateLimitPartition.GetFixedWindowLimiter(
      $"password-reset-confirm:{httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown"}",
      _ => new FixedWindowRateLimiterOptions
      {
        PermitLimit = 10,
        Window = TimeSpan.FromMinutes(15),
        QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
        QueueLimit = 0,
        AutoReplenishment = true,
      }));
});

var app = builder.Build();

// Render terminates TLS at its edge proxy.  The production environment enables
// forwarded headers so the application can correctly see the original HTTPS scheme.
app.UseForwardedHeaders();

using (var scope = app.Services.CreateScope())
{
  var database = scope.ServiceProvider.GetRequiredService<HomeFoodDbContext>();
  await database.Database.EnsureCreatedAsync();
  // EnsureCreated does not add new tables to an existing database.
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `DataProtectionKeys` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `FriendlyName` LONGTEXT NULL,
      `Xml` LONGTEXT NULL,
      PRIMARY KEY (`Id`)
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `GoogleIdentities` (
      `Subject` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
      `UserId` INT NOT NULL,
      PRIMARY KEY (`Subject`),
      UNIQUE KEY `IX_GoogleIdentities_UserId` (`UserId`),
      CONSTRAINT `FK_GoogleIdentities_Users_UserId`
        FOREIGN KEY (`UserId`) REFERENCES `Users` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `FacebookIdentities` (
      `Subject` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
      `UserId` INT NOT NULL,
      PRIMARY KEY (`Subject`),
      UNIQUE KEY `IX_FacebookIdentities_UserId` (`UserId`),
      CONSTRAINT `FK_FacebookIdentities_Users_UserId`
        FOREIGN KEY (`UserId`) REFERENCES `Users` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `Orders` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `UserId` INT NOT NULL,
      `CustomerName` VARCHAR(100) NOT NULL,
      `Phone` VARCHAR(20) NOT NULL,
      `DeliveryAddress` VARCHAR(500) NOT NULL,
      `Pincode` VARCHAR(6) NOT NULL,
      `DeliveryType` VARCHAR(20) NOT NULL,
      `SpecialInstructions` VARCHAR(500) NULL,
      `Total` DECIMAL(10,2) NOT NULL,
      `Status` VARCHAR(32) NOT NULL,
      `CreatedUtc` DATETIME(6) NOT NULL,
      PRIMARY KEY (`Id`),
      KEY `IX_Orders_UserId_CreatedUtc` (`UserId`, `CreatedUtc`),
      CONSTRAINT `FK_Orders_Users_UserId`
        FOREIGN KEY (`UserId`) REFERENCES `Users` (`Id`) ON DELETE RESTRICT
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `OrderItems` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `OrderId` INT NOT NULL,
      `ProductId` VARCHAR(100) NOT NULL,
      `ProductName` VARCHAR(150) NOT NULL,
      `UnitPrice` DECIMAL(10,2) NOT NULL,
      `Quantity` INT NOT NULL,
      `LineTotal` DECIMAL(10,2) NOT NULL,
      PRIMARY KEY (`Id`),
      KEY `IX_OrderItems_OrderId` (`OrderId`),
      CONSTRAINT `FK_OrderItems_Orders_OrderId`
        FOREIGN KEY (`OrderId`) REFERENCES `Orders` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `PasswordResetOtps` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `UserId` INT NOT NULL,
      `CodeHash` VARCHAR(512) NOT NULL,
      `FailedAttempts` INT NOT NULL DEFAULT 0,
      `CreatedUtc` DATETIME(6) NOT NULL,
      `ExpiresUtc` DATETIME(6) NOT NULL,
      `ConsumedUtc` DATETIME(6) NULL,
      PRIMARY KEY (`Id`),
      KEY `IX_PasswordResetOtps_UserId_ExpiresUtc` (`UserId`, `ExpiresUtc`),
      CONSTRAINT `FK_PasswordResetOtps_Users_UserId`
        FOREIGN KEY (`UserId`) REFERENCES `Users` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `OrderCheckoutDetails` (
      `OrderId` INT NOT NULL,
      `FulfilmentType` VARCHAR(20) NOT NULL,
      `PaymentMethod` VARCHAR(30) NOT NULL,
      `ScheduleMode` VARCHAR(20) NOT NULL,
      `ScheduledForUtc` DATETIME(6) NULL,
      `DeliverySlot` VARCHAR(100) NULL,
      `CouponCode` VARCHAR(40) NULL,
      `Subtotal` DECIMAL(10,2) NOT NULL,
      `DeliveryFee` DECIMAL(10,2) NOT NULL,
      `Discount` DECIMAL(10,2) NOT NULL,
      `EstimatedArrivalUtc` DATETIME(6) NULL,
      PRIMARY KEY (`OrderId`),
      CONSTRAINT `FK_OrderCheckoutDetails_Orders_OrderId`
        FOREIGN KEY (`OrderId`) REFERENCES `Orders` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `OrderStatusUpdates` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `OrderId` INT NOT NULL,
      `Status` VARCHAR(40) NOT NULL,
      `Note` VARCHAR(250) NULL,
      `UpdatedUtc` DATETIME(6) NOT NULL,
      PRIMARY KEY (`Id`),
      KEY `IX_OrderStatusUpdates_OrderId_UpdatedUtc` (`OrderId`, `UpdatedUtc`),
      CONSTRAINT `FK_OrderStatusUpdates_Orders_OrderId`
        FOREIGN KEY (`OrderId`) REFERENCES `Orders` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `OrderItemCustomizations` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `OrderId` INT NOT NULL,
      `ProductId` VARCHAR(100) NOT NULL,
      `SpiceLevel` VARCHAR(20) NOT NULL,
      `NoOnionGarlic` TINYINT(1) NOT NULL,
      `AddOn` VARCHAR(50) NOT NULL,
      `AddOnPrice` DECIMAL(10,2) NOT NULL,
      `PortionSize` VARCHAR(20) NOT NULL,
      `PortionPrice` DECIMAL(10,2) NOT NULL,
      `Note` VARCHAR(180) NULL,
      PRIMARY KEY (`Id`),
      KEY `IX_OrderItemCustomizations_OrderId_ProductId` (`OrderId`, `ProductId`),
      CONSTRAINT `FK_OrderItemCustomizations_Orders_OrderId`
        FOREIGN KEY (`OrderId`) REFERENCES `Orders` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `SavedAddresses` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `UserId` INT NOT NULL,
      `Label` VARCHAR(30) NOT NULL,
      `Address` VARCHAR(500) NOT NULL,
      `Pincode` VARCHAR(6) NOT NULL,
      `DeliveryType` VARCHAR(20) NOT NULL,
      `RecipientName` VARCHAR(100) NULL,
      `Phone` VARCHAR(10) NULL,
      `IsDefault` TINYINT(1) NOT NULL DEFAULT 0,
      `UpdatedUtc` DATETIME(6) NOT NULL,
      PRIMARY KEY (`Id`),
      UNIQUE KEY `IX_SavedAddresses_UserId_Label` (`UserId`, `Label`),
      CONSTRAINT `FK_SavedAddresses_Users_UserId`
        FOREIGN KEY (`UserId`) REFERENCES `Users` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  // Existing installations have saved addresses without recipient details.
  // Add nullable columns so those records remain available without fabricating data.
  var savedAddressColumns = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
  await database.Database.OpenConnectionAsync();
  try
  {
    await using var command = database.Database.GetDbConnection().CreateCommand();
    command.CommandText = "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'SavedAddresses' AND COLUMN_NAME IN ('RecipientName', 'Phone')";
    await using var reader = await command.ExecuteReaderAsync();
    while (await reader.ReadAsync()) savedAddressColumns.Add(reader.GetString(0));
  }
  finally
  {
    await database.Database.CloseConnectionAsync();
  }
  if (!savedAddressColumns.Contains("RecipientName"))
  {
    try { await database.Database.ExecuteSqlRawAsync("ALTER TABLE `SavedAddresses` ADD COLUMN `RecipientName` VARCHAR(100) NULL"); }
    catch (MySqlConnector.MySqlException exception) when (exception.Number == 1060) { /* Another app instance added it. */ }
  }
  if (!savedAddressColumns.Contains("Phone"))
  {
    try { await database.Database.ExecuteSqlRawAsync("ALTER TABLE `SavedAddresses` ADD COLUMN `Phone` VARCHAR(10) NULL"); }
    catch (MySqlConnector.MySqlException exception) when (exception.Number == 1060) { /* Another app instance added it. */ }
  }
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `UserFavourites` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `UserId` INT NOT NULL,
      `ProductId` VARCHAR(100) NOT NULL,
      `CreatedUtc` DATETIME(6) NOT NULL,
      PRIMARY KEY (`Id`),
      UNIQUE KEY `IX_UserFavourites_UserId_ProductId` (`UserId`, `ProductId`),
      CONSTRAINT `FK_UserFavourites_Users_UserId`
        FOREIGN KEY (`UserId`) REFERENCES `Users` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
  await database.Database.ExecuteSqlRawAsync("""
    CREATE TABLE IF NOT EXISTS `OrderReviews` (
      `Id` INT NOT NULL AUTO_INCREMENT,
      `OrderId` INT NOT NULL,
      `Rating` INT NOT NULL,
      `Comment` VARCHAR(300) NULL,
      `CreatedUtc` DATETIME(6) NOT NULL,
      `UpdatedUtc` DATETIME(6) NOT NULL,
      PRIMARY KEY (`Id`),
      UNIQUE KEY `IX_OrderReviews_OrderId` (`OrderId`),
      CONSTRAINT `FK_OrderReviews_Orders_OrderId`
        FOREIGN KEY (`OrderId`) REFERENCES `Orders` (`Id`) ON DELETE CASCADE
    ) ENGINE=InnoDB;
    """);
}

if (!app.Environment.IsDevelopment())
{
  app.UseExceptionHandler("/login.html");
  app.UseHsts();
  app.UseHttpsRedirection();
}

app.UseRouting();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

var protectedPages = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
{
  "/home.html",
  "/menu.html",
  "/order.html",
  "/profile.html",
};

app.Use(async (context, next) =>
{
  var isProtectedPage = HttpMethods.IsGet(context.Request.Method)
    && protectedPages.Contains(context.Request.Path.Value ?? string.Empty)
    && context.User.Identity?.IsAuthenticated != true;

  if (isProtectedPage)
  {
    var requestedPath = $"{context.Request.PathBase}{context.Request.Path}{context.Request.QueryString}";
    context.Response.Redirect($"/login.html?returnUrl={Uri.EscapeDataString(requestedPath)}");
    return;
  }

  await next();
});

var staticFileContentTypes = new FileExtensionContentTypeProvider();
staticFileContentTypes.Mappings[".avif"] = "image/avif";
staticFileContentTypes.Mappings[".webp"] = "image/webp";
app.UseStaticFiles(new StaticFileOptions
{
  ContentTypeProvider = staticFileContentTypes,
});

app.MapGet("/", () => Results.Redirect("/index.html"));

app.MapGet("/api/auth/csrf", (HttpContext context, IAntiforgery antiforgery) =>
{
  var tokens = antiforgery.GetAndStoreTokens(context);
  return Results.Ok(new { token = tokens.RequestToken });
});

app.MapGet("/api/auth/facebook/start", async (HttpContext context, string? returnUrl) =>
{
  var destination = SafeSignInReturnUrl(returnUrl);
  if (!facebookConfigured)
    return Results.Redirect($"/login.html?facebookError=unavailable&returnUrl={Uri.EscapeDataString(destination)}");

  await context.SignOutAsync("FacebookExternal");
  var callback = $"/api/auth/facebook/complete?returnUrl={Uri.EscapeDataString(destination)}";
  var properties = new AuthenticationProperties { RedirectUri = callback };
  properties.Items["returnUrl"] = destination;
  return Results.Challenge(properties, ["Facebook"]);
});

app.MapGet("/api/auth/facebook/complete", async (
  HttpContext context, HomeFoodDbContext database, IPasswordHasher<AppUser> passwordHasher, string? returnUrl) =>
{
  var destination = SafeSignInReturnUrl(returnUrl);
  var external = await context.AuthenticateAsync("FacebookExternal");
  await context.SignOutAsync("FacebookExternal");
  var principal = external.Principal;
  var subject = principal?.FindFirstValue(ClaimTypes.NameIdentifier);
  if (!external.Succeeded || string.IsNullOrWhiteSpace(subject) || subject.Length > 255 || !subject.All(char.IsAsciiDigit))
    return Results.Redirect($"/login.html?facebookError=failed&returnUrl={Uri.EscapeDataString(destination)}");

  var existingFacebook = await database.FacebookIdentities.Include(identity => identity.User)
    .SingleOrDefaultAsync(identity => identity.Subject == subject);
  var user = existingFacebook?.User;
  if (user is null)
  {
    // Facebook does not supply a verified-email claim: never use its email for password reset or account linking.
    var email = principal?.FindFirstValue(ClaimTypes.Email);
    if (!string.IsNullOrWhiteSpace(email))
    {
      try
      {
        var normalizedEmail = AuthValidator.NormalizeEmail(email);
        if (await database.Users.AnyAsync(account => account.NormalizedIdentifier == normalizedEmail.Value))
          return Results.Redirect($"/login.html?facebookError=existing&returnUrl={Uri.EscapeDataString(destination)}");
      }
      catch (ArgumentException) { /* A missing or invalid email cannot identify a local account. */ }
    }

    var providerIdentifier = "facebook:" + Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(subject)));
    var name = principal?.FindFirstValue(ClaimTypes.Name)?.Trim();
    if (string.IsNullOrWhiteSpace(name)) name = "Facebook user";
    user = new AppUser
    {
      DisplayName = name[..Math.Min(name.Length, 100)],
      Identifier = providerIdentifier,
      NormalizedIdentifier = providerIdentifier,
      CreatedUtc = DateTimeOffset.UtcNow,
    };
    user.PasswordHash = passwordHasher.HashPassword(user, Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)));
    database.FacebookIdentities.Add(new FacebookIdentity { Subject = subject, User = user });
    try { await database.SaveChangesAsync(); }
    catch (DbUpdateException)
    {
      return Results.Redirect($"/login.html?facebookError=failed&returnUrl={Uri.EscapeDataString(destination)}");
    }
  }

  await SignInUserAsync(context, user);
  return Results.Redirect(destination);
});

app.MapGet("/api/auth/google/start", async (HttpContext context, string? returnUrl) =>
{
  var destination = SafeSignInReturnUrl(returnUrl);
  if (!googleConfigured)
    return Results.Redirect($"/login.html?googleError=unavailable&returnUrl={Uri.EscapeDataString(destination)}");

  await context.SignOutAsync("GoogleExternal");
  var callback = $"/api/auth/google/complete?returnUrl={Uri.EscapeDataString(destination)}";
  var properties = new AuthenticationProperties { RedirectUri = callback };
  properties.Items["returnUrl"] = destination;
  return Results.Challenge(properties, ["Google"]);
});

app.MapGet("/api/auth/google/complete", async (
  HttpContext context, HomeFoodDbContext database, IPasswordHasher<AppUser> passwordHasher, string? returnUrl) =>
{
  var destination = SafeSignInReturnUrl(returnUrl);
  var external = await context.AuthenticateAsync("GoogleExternal");
  await context.SignOutAsync("GoogleExternal");
  var principal = external.Principal;
  var subject = principal?.FindFirstValue(ClaimTypes.NameIdentifier);
  var email = principal?.FindFirstValue(ClaimTypes.Email);
  var verified = principal?.FindFirstValue("google_email_verified");
  if (!external.Succeeded || string.IsNullOrWhiteSpace(subject) || subject.Length > 255 ||
      !string.Equals(verified, "true", StringComparison.OrdinalIgnoreCase))
    return Results.Redirect($"/login.html?googleError=failed&returnUrl={Uri.EscapeDataString(destination)}");

  NormalizedIdentifier normalizedEmail;
  try { normalizedEmail = AuthValidator.NormalizeEmail(email); }
  catch (ArgumentException) { return Results.Redirect($"/login.html?googleError=failed&returnUrl={Uri.EscapeDataString(destination)}"); }

  var existingGoogle = await database.GoogleIdentities.Include(identity => identity.User)
    .SingleOrDefaultAsync(identity => identity.Subject == subject);
  var user = existingGoogle?.User;
  if (user is null)
  {
    // Local email addresses are not verified. Never link them silently by email.
    if (await database.Users.AnyAsync(account => account.NormalizedIdentifier == normalizedEmail.Value))
      return Results.Redirect($"/login.html?googleError=existing&returnUrl={Uri.EscapeDataString(destination)}");

    var name = principal?.FindFirstValue(ClaimTypes.Name)?.Trim();
    if (string.IsNullOrWhiteSpace(name)) name = normalizedEmail.DisplayValue;
    user = new AppUser
    {
      DisplayName = name[..Math.Min(name.Length, 100)],
      Identifier = normalizedEmail.DisplayValue,
      NormalizedIdentifier = normalizedEmail.Value,
      CreatedUtc = DateTimeOffset.UtcNow,
    };
    user.PasswordHash = passwordHasher.HashPassword(user, Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)));
    database.GoogleIdentities.Add(new GoogleIdentity { Subject = subject, User = user });
    try { await database.SaveChangesAsync(); }
    catch (DbUpdateException)
    {
      return Results.Redirect($"/login.html?googleError=failed&returnUrl={Uri.EscapeDataString(destination)}");
    }
  }

  await SignInUserAsync(context, user);
  return Results.Redirect(destination);
});

app.MapPost("/api/auth/register", async (
  RegisterRequest? request,
  HomeFoodDbContext database,
  IPasswordHasher<AppUser> passwordHasher,
  IAntiforgery antiforgery,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(
      new { message = "Your security token expired. Please refresh the page and try again." },
      statusCode: StatusCodes.Status400BadRequest);
  }

  var errors = AuthValidator.ValidateRegistration(request);
  if (errors.Count > 0) return Results.ValidationProblem(errors);

  var normalizedIdentifier = AuthValidator.NormalizeIdentifier(request!.Identifier!);
  var alreadyRegistered = await database.Users.AnyAsync(
    user => user.NormalizedIdentifier == normalizedIdentifier.Value,
    cancellationToken);

  if (alreadyRegistered)
  {
    return Results.Json(
      new { message = "An account already exists for that email address or mobile number. Please sign in instead." },
      statusCode: StatusCodes.Status409Conflict);
  }

  var user = new AppUser
  {
    DisplayName = request.Name!.Trim(),
    Identifier = normalizedIdentifier.DisplayValue,
    NormalizedIdentifier = normalizedIdentifier.Value,
    CreatedUtc = DateTimeOffset.UtcNow,
  };
  user.PasswordHash = passwordHasher.HashPassword(user, request.Password!);

  database.Users.Add(user);

  try
  {
    await database.SaveChangesAsync(cancellationToken);
  }
  catch (DbUpdateException)
  {
    return Results.Json(
      new { message = "An account already exists for that email address or mobile number. Please sign in instead." },
      statusCode: StatusCodes.Status409Conflict);
  }

  await SignInUserAsync(context, user);
  return Results.Created("/api/auth/me", AuthResponse.From(user));
})
  .RequireRateLimiting("authentication");

app.MapPost("/api/auth/login", async (
  LoginRequest? request,
  HomeFoodDbContext database,
  IPasswordHasher<AppUser> passwordHasher,
  IAntiforgery antiforgery,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(
      new { message = "Your security token expired. Please refresh the page and try again." },
      statusCode: StatusCodes.Status400BadRequest);
  }

  var errors = AuthValidator.ValidateLogin(request);
  if (errors.Count > 0) return Results.ValidationProblem(errors);

  var normalizedIdentifier = AuthValidator.NormalizeIdentifier(request!.Identifier!);
  var user = await database.Users.SingleOrDefaultAsync(
    account => account.NormalizedIdentifier == normalizedIdentifier.Value,
    cancellationToken);

  if (user is null || passwordHasher.VerifyHashedPassword(user, user.PasswordHash, request.Password!) == PasswordVerificationResult.Failed)
  {
    return Results.Json(
      new { message = "We could not sign you in with those details. Please check them and try again." },
      statusCode: StatusCodes.Status401Unauthorized);
  }

  await SignInUserAsync(context, user);
  return Results.Ok(AuthResponse.From(user));
})
  .RequireRateLimiting("authentication");

app.MapPost("/api/auth/password-reset/request", async (
  PasswordResetRequest? request,
  HomeFoodDbContext database,
  IPasswordHasher<PasswordResetOtp> passwordHasher,
  IPasswordResetEmailSender emailSender,
  IPasswordResetSmsSender smsSender,
  IAntiforgery antiforgery,
  ILogger<Program> logger,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(
      new { message = "Your security token expired. Please refresh the page and try again." },
      statusCode: StatusCodes.Status400BadRequest);
  }

  var errors = AuthValidator.ValidatePasswordResetRequest(request);
  if (errors.Count > 0) return Results.ValidationProblem(errors);

  var normalizedIdentifier = AuthValidator.NormalizeIdentifier(request!.Email!);
  var isPhone = normalizedIdentifier.Value.StartsWith("phone:", StringComparison.Ordinal);
  if (isPhone ? !smsSender.IsConfigured : !emailSender.IsConfigured)
  {
    logger.LogWarning("A password reset was requested while the {Channel} service is not configured.", isPhone ? "SMS" : "email");
    return Results.Json(
      new { message = isPhone ? "Password reset by SMS is not available right now. Please contact Keerthan's Home Food for help." : "Password reset email is not available right now. Please contact Keerthan's Home Food for help." },
      statusCode: StatusCodes.Status503ServiceUnavailable);
  }

  var user = await database.Users.SingleOrDefaultAsync(
    account => account.NormalizedIdentifier == normalizedIdentifier.Value,
    cancellationToken);

  // Keep this response identical for existing and unknown accounts to avoid account enumeration.
  if (user is null)
  {
    return Results.Ok(new { message = PasswordResetRequestMessage });
  }

  var now = DateTimeOffset.UtcNow;
  // Bound repeat deliveries to the same account even when requests come from different IPs.
  if (await database.PasswordResetOtps.AnyAsync(
    otp => otp.UserId == user.Id && otp.CreatedUtc > now.AddMinutes(-1), cancellationToken))
  {
    return Results.Ok(new { message = PasswordResetRequestMessage });
  }

  var existingCodes = await database.PasswordResetOtps
    .Where(otp => otp.UserId == user.Id && otp.ConsumedUtc == null)
    .ToListAsync(cancellationToken);

  foreach (var existingCode in existingCodes)
  {
    existingCode.ConsumedUtc = now;
  }

  var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
  var passwordResetOtp = new PasswordResetOtp
  {
    UserId = user.Id,
    CreatedUtc = now,
    ExpiresUtc = now.AddMinutes(PasswordResetCodeLifetimeMinutes),
  };
  passwordResetOtp.CodeHash = passwordHasher.HashPassword(passwordResetOtp, code);
  database.PasswordResetOtps.Add(passwordResetOtp);
  await database.SaveChangesAsync(cancellationToken);

  try
  {
    if (isPhone)
      await smsSender.SendCodeAsync(normalizedIdentifier.Value["phone:".Length..], code, cancellationToken);
    else
      await emailSender.SendCodeAsync(normalizedIdentifier.DisplayValue, code, cancellationToken);
  }
  catch (Exception exception)
  {
    // Do not leave a usable code behind if sending the email failed. The response stays generic.
    passwordResetOtp.ConsumedUtc = DateTimeOffset.UtcNow;
    await database.SaveChangesAsync(cancellationToken);
    logger.LogError("Unable to send a password reset {Channel}. Error type: {ErrorType}.", isPhone ? "SMS" : "email", exception.GetType().Name);
  }

  return Results.Ok(new { message = PasswordResetRequestMessage });
})
  .RequireRateLimiting("password-reset-request");

app.MapPost("/api/auth/password-reset/confirm", async (
  CompletePasswordResetRequest? request,
  HomeFoodDbContext database,
  IPasswordHasher<AppUser> userPasswordHasher,
  IPasswordHasher<PasswordResetOtp> otpPasswordHasher,
  IAntiforgery antiforgery,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(
      new { message = "Your security token expired. Please refresh the page and try again." },
      statusCode: StatusCodes.Status400BadRequest);
  }

  var errors = AuthValidator.ValidatePasswordResetCompletion(request);
  if (errors.Count > 0) return Results.ValidationProblem(errors);

  var normalizedIdentifier = AuthValidator.NormalizeIdentifier(request!.Email!);
  var user = await database.Users.SingleOrDefaultAsync(
    account => account.NormalizedIdentifier == normalizedIdentifier.Value,
    cancellationToken);

  const string invalidCodeMessage = "That code is invalid or has expired. Request a new one and try again.";
  if (user is null)
  {
    return Results.Json(new { message = invalidCodeMessage }, statusCode: StatusCodes.Status400BadRequest);
  }

  var now = DateTimeOffset.UtcNow;
  var passwordResetOtp = await database.PasswordResetOtps
    .Where(otp => otp.UserId == user.Id && otp.ConsumedUtc == null)
    .OrderByDescending(otp => otp.CreatedUtc)
    .FirstOrDefaultAsync(cancellationToken);

  if (passwordResetOtp is null)
  {
    return Results.Json(new { message = invalidCodeMessage }, statusCode: StatusCodes.Status400BadRequest);
  }

  if (passwordResetOtp.ExpiresUtc <= now || passwordResetOtp.FailedAttempts >= MaxPasswordResetCodeAttempts)
  {
    passwordResetOtp.ConsumedUtc = now;
    await database.SaveChangesAsync(cancellationToken);
    return Results.Json(new { message = invalidCodeMessage }, statusCode: StatusCodes.Status400BadRequest);
  }

  var verification = otpPasswordHasher.VerifyHashedPassword(
    passwordResetOtp,
    passwordResetOtp.CodeHash,
    request.Otp!.Trim());
  if (verification == PasswordVerificationResult.Failed)
  {
    passwordResetOtp.FailedAttempts += 1;
    if (passwordResetOtp.FailedAttempts >= MaxPasswordResetCodeAttempts)
    {
      passwordResetOtp.ConsumedUtc = now;
    }

    await database.SaveChangesAsync(cancellationToken);
    return Results.Json(new { message = invalidCodeMessage }, statusCode: StatusCodes.Status400BadRequest);
  }

  user.PasswordHash = userPasswordHasher.HashPassword(user, request.NewPassword!);
  passwordResetOtp.ConsumedUtc = now;

  var otherActiveCodes = await database.PasswordResetOtps
    .Where(otp => otp.UserId == user.Id && otp.Id != passwordResetOtp.Id && otp.ConsumedUtc == null)
    .ToListAsync(cancellationToken);
  foreach (var otherCode in otherActiveCodes)
  {
    otherCode.ConsumedUtc = now;
  }

  await database.SaveChangesAsync(cancellationToken);
  await SignInUserAsync(context, user);
  return Results.Ok(AuthResponse.From(user));
})
  .RequireRateLimiting("password-reset-confirm");

app.MapPost("/api/auth/logout", async (HttpContext context, IAntiforgery antiforgery) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(
      new { message = "Your security token expired. Please refresh the page and try again." },
      statusCode: StatusCodes.Status400BadRequest);
  }

  await context.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
  return Results.NoContent();
})
  .RequireAuthorization();

app.MapGet("/api/auth/me", (HttpContext context) =>
{
  var id = context.User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
  var name = context.User.FindFirst(ClaimTypes.Name)?.Value;

  return Results.Ok(new AuthResponse(id, name ?? string.Empty));
})
  .RequireAuthorization();

app.MapGet("/api/restaurant/status", () =>
{
  var availability = OrderingRules.GetRestaurantAvailability(DateTimeOffset.UtcNow);
  return Results.Ok(new
  {
    isOpen = availability.IsOpen,
    message = availability.Message,
    hours = availability.Hours,
    standardDeliveryFee = OrderingRules.StandardDeliveryFee,
    freeDeliveryThreshold = OrderingRules.FreeDeliveryThreshold,
    deliverySlots = OrderingRules.DeliverySlots,
    menu = MenuCatalog.All.Select(item => new
    {
      id = item.Id,
      isAvailable = item.IsAvailable,
      preparationMinutes = item.PreparationMinutes,
    }),
  });
});

app.MapGet("/api/addresses", async (
  HomeFoodDbContext database,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();

  var addresses = await database.SavedAddresses
    .AsNoTracking()
    .Where(address => address.UserId == userId.Value)
    .OrderByDescending(address => address.IsDefault)
    .ThenBy(address => address.Label)
    .Select(address => new
    {
      id = address.Id,
      label = address.Label,
      address = address.Address,
      pincode = address.Pincode,
      deliveryType = address.DeliveryType,
      recipientName = address.RecipientName,
      phone = address.Phone,
      isDefault = address.IsDefault,
    })
    .ToListAsync(cancellationToken);

  return Results.Ok(addresses);
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapPost("/api/addresses", async (
  SaveAddressRequest? request,
  HomeFoodDbContext database,
  IAntiforgery antiforgery,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(new { message = "Your security token expired. Please refresh the page and try again." }, statusCode: StatusCodes.Status400BadRequest);
  }

  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();

  var label = request?.Label?.Trim();
  var address = request?.Address?.Trim();
  var pincode = request?.Pincode?.Trim();
  var deliveryType = request?.DeliveryType?.Trim();
  var recipientName = request?.RecipientName?.Trim();
  var phone = request?.Phone?.Trim();
  var errors = new Dictionary<string, string[]>();
  if (string.IsNullOrWhiteSpace(label) || label.Length > 30)
    errors["label"] = ["Enter an address name using 30 characters or fewer."];
  if (string.IsNullOrWhiteSpace(address) || address.Length is < 8 or > 500)
    errors["address"] = ["Enter a delivery address between 8 and 500 characters."];
  if (!OrderingRules.IsServiceablePincode(pincode))
    errors["pincode"] = ["We currently deliver only to selected Visakhapatnam pincodes (530–534)."];
  if (deliveryType is not ("Home" or "Office"))
    errors["deliveryType"] = ["Choose Home or Office for delivery."];
  if (string.IsNullOrWhiteSpace(recipientName) || recipientName.Length > 100)
    errors["recipientName"] = ["Enter the recipient's name using 100 characters or fewer."];
  if (string.IsNullOrWhiteSpace(phone) || phone.Length != 10 || !phone.All(char.IsAsciiDigit))
    errors["phone"] = ["Enter a valid 10-digit phone number."];
  if (errors.Count > 0) return Results.ValidationProblem(errors);

  if (await database.SavedAddresses.AnyAsync(item => item.UserId == userId.Value && item.Label == label, cancellationToken))
    return Results.Conflict(new { message = "You already have an address with that name. Choose a different name." });

  var savedAddress = new SavedAddress
  {
    UserId = userId.Value,
    Label = label!,
    Address = address!,
    Pincode = pincode!,
    DeliveryType = deliveryType!,
    RecipientName = recipientName!,
    Phone = phone!,
    IsDefault = !await database.SavedAddresses.AnyAsync(item => item.UserId == userId.Value, cancellationToken),
    UpdatedUtc = DateTimeOffset.UtcNow,
  };
  database.SavedAddresses.Add(savedAddress);
  try
  {
    await database.SaveChangesAsync(cancellationToken);
  }
  catch (DbUpdateException exception) when (exception.InnerException is MySqlConnector.MySqlException { Number: 1062 })
  {
    return Results.Conflict(new { message = "You already have an address with that name. Choose a different name." });
  }

  return Results.Created("/api/addresses", new
  {
    id = savedAddress.Id,
    label = savedAddress.Label,
    address = savedAddress.Address,
    pincode = savedAddress.Pincode,
    deliveryType = savedAddress.DeliveryType,
    recipientName = savedAddress.RecipientName,
    phone = savedAddress.Phone,
    isDefault = savedAddress.IsDefault,
  });
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapGet("/api/favourites", async (
  HomeFoodDbContext database,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();

  var productIds = await database.UserFavourites
    .AsNoTracking()
    .Where(favourite => favourite.UserId == userId.Value)
    .OrderBy(favourite => favourite.ProductId)
    .Select(favourite => favourite.ProductId)
    .ToListAsync(cancellationToken);

  return Results.Ok(new { productIds });
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapPut("/api/favourites/{productId}", async (
  string productId,
  HomeFoodDbContext database,
  IAntiforgery antiforgery,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(new { message = "Your security token expired. Please refresh the page and try again." }, statusCode: StatusCodes.Status400BadRequest);
  }

  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();
  if (!MenuCatalog.TryGet(productId, out _)) return Results.NotFound(new { message = "That dish is no longer available." });

  var alreadySaved = await database.UserFavourites.AnyAsync(
    favourite => favourite.UserId == userId.Value && favourite.ProductId == productId,
    cancellationToken);
  if (!alreadySaved)
  {
    database.UserFavourites.Add(new UserFavourite
    {
      UserId = userId.Value,
      ProductId = productId,
      CreatedUtc = DateTimeOffset.UtcNow,
    });
    await database.SaveChangesAsync(cancellationToken);
  }

  return Results.Ok(new { productId });
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapDelete("/api/favourites/{productId}", async (
  string productId,
  HomeFoodDbContext database,
  IAntiforgery antiforgery,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(new { message = "Your security token expired. Please refresh the page and try again." }, statusCode: StatusCodes.Status400BadRequest);
  }

  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();

  var favourite = await database.UserFavourites.SingleOrDefaultAsync(
    item => item.UserId == userId.Value && item.ProductId == productId,
    cancellationToken);
  if (favourite is not null)
  {
    database.UserFavourites.Remove(favourite);
    await database.SaveChangesAsync(cancellationToken);
  }

  return Results.NoContent();
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapGet("/api/loyalty", async (
  HomeFoodDbContext database,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();

  var orderCount = await database.Orders.CountAsync(order => order.UserId == userId.Value, cancellationToken);
  var totalSpent = await database.Orders
    .Where(order => order.UserId == userId.Value)
    .Select(order => (decimal?)order.Total)
    .SumAsync(cancellationToken) ?? 0m;
  var points = (int)Math.Floor(totalSpent / 100m);

  return Results.Ok(new
  {
    points,
    orderCount,
    pointsToNextReward = Math.Max(0, 50 - (points % 50)),
  });
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapPost("/api/orders", async (
  CreateOrderRequest? request,
  HomeFoodDbContext database,
  IAntiforgery antiforgery,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(
      new { message = "Your security token expired. Please refresh the page and try again." },
      statusCode: StatusCodes.Status400BadRequest);
  }

  var errors = ValidateOrder(request);
  if (errors.Count > 0) return Results.ValidationProblem(errors);

  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();

  var requestedLines = new Dictionary<string, (int Quantity, MenuCatalogItem Item, AppliedDishCustomization Customization)>(StringComparer.OrdinalIgnoreCase);
  foreach (var line in request!.Items!)
  {
    if (!MenuCatalog.TryGet(line.ProductId, out var menuItem))
    {
      errors["items"] = ["Your cart contains an item that is no longer available. Please refresh the menu."];
      continue;
    }

    if (!menuItem.IsAvailable)
    {
      errors["items"] = [$"{menuItem.Name} is sold out right now. Please choose another dish."];
      continue;
    }

    if (requestedLines.ContainsKey(menuItem.Id))
    {
      errors["items"] = ["Choose each dish once, then adjust its quantity in your food bag."];
      continue;
    }

    if (line.Quantity is < 1 or > 99)
    {
      errors["items"] = ["Choose between 1 and 99 of each menu item."];
      continue;
    }

    var customization = OrderingRules.Normalize(line.Customization);
    requestedLines[menuItem.Id] = (line.Quantity, menuItem, customization);
  }

  if (errors.Count > 0) return Results.ValidationProblem(errors);

  var fulfilmentType = request.FulfilmentType!.Trim();
  var scheduleMode = request.ScheduleMode!.Trim();
  var now = DateTimeOffset.UtcNow;
  var availability = OrderingRules.GetRestaurantAvailability(now);
  if (!availability.IsOpen && scheduleMode != "Scheduled")
  {
    return Results.Conflict(new { message = "Keekos Restaurant is closed right now. Choose a later delivery time to schedule your order." });
  }

  var subtotal = requestedLines.Values.Sum(line =>
    (line.Item.Price + line.Customization.AddOnPrice + line.Customization.PortionPrice) * line.Quantity);
  if (fulfilmentType == "Delivery" && !OrderingRules.IsServiceablePincode(request.Pincode))
  {
    return Results.ValidationProblem(new Dictionary<string, string[]>
    {
      ["pincode"] = ["We currently deliver only to selected Visakhapatnam pincodes (530–534). Choose pickup or use a serviceable pincode."]
    });
  }

  CouponOffer? coupon;
  if (!OrderingRules.TryGetCoupon(request.CouponCode, out coupon))
  {
    return Results.ValidationProblem(new Dictionary<string, string[]>
    {
      ["couponCode"] = ["That offer code is not recognised. Try WELCOME10, SAVE20, KEEKOS50, or FRIEND50."]
    });
  }

  var isFirstOrder = !await database.Orders.AnyAsync(order => order.UserId == userId.Value, cancellationToken);
  var discount = OrderingRules.CalculateDiscount(coupon, subtotal, isFirstOrder);
  if (coupon is not null && discount == 0)
  {
    return Results.ValidationProblem(new Dictionary<string, string[]>
    {
      ["couponCode"] = [coupon.Code == "WELCOME10"
        ? "WELCOME10 is for your first order only."
        : $"This offer needs a food subtotal of at least Rs. {(coupon.Code == "SAVE20" ? OrderingRules.Save20Minimum : OrderingRules.LargeOrderOfferMinimum):0}."]
    });
  }

  var scheduledFor = scheduleMode == "Scheduled" ? request.ScheduledFor : null;
  if (scheduleMode == "Scheduled" && (scheduledFor is null || scheduledFor <= now.AddMinutes(30) || scheduledFor > now.AddDays(7)))
  {
    return Results.ValidationProblem(new Dictionary<string, string[]>
    {
      ["scheduledFor"] = ["Choose a time at least 30 minutes from now and within the next 7 days."]
    });
  }

  var deliveryFee = OrderingRules.DeliveryFeeFor(fulfilmentType, subtotal);
  var estimatedArrival = (scheduledFor ?? now).AddMinutes(
    fulfilmentType == "Pickup" ? OrderingRules.EstimatedPickupMinutes : OrderingRules.EstimatedDeliveryMinutes);

  var order = new FoodOrder
  {
    UserId = userId.Value,
    CustomerName = request.CustomerName!.Trim(),
    Phone = request.Phone!.Trim(),
    DeliveryAddress = fulfilmentType == "Pickup" ? "Pickup from Keekos Restaurant" : request.DeliveryAddress!.Trim(),
    Pincode = fulfilmentType == "Pickup" ? "531173" : request.Pincode!.Trim(),
    DeliveryType = fulfilmentType == "Pickup" ? "Pickup" : request.DeliveryType!.Trim(),
    SpecialInstructions = string.IsNullOrWhiteSpace(request.SpecialInstructions)
      ? null
      : request.SpecialInstructions.Trim(),
    Status = "Confirmed",
    CreatedUtc = now,
    CheckoutDetails = new OrderCheckoutDetails
    {
      FulfilmentType = fulfilmentType,
      PaymentMethod = request.PaymentMethod!.Trim(),
      ScheduleMode = scheduleMode,
      ScheduledForUtc = scheduledFor,
      DeliverySlot = string.IsNullOrWhiteSpace(request.DeliverySlot) ? null : request.DeliverySlot.Trim(),
      CouponCode = coupon?.Code,
      Subtotal = subtotal,
      DeliveryFee = deliveryFee,
      Discount = discount,
      EstimatedArrivalUtc = estimatedArrival,
    },
  };

  foreach (var (productId, line) in requestedLines)
  {
    var unitPrice = line.Item.Price + line.Customization.AddOnPrice + line.Customization.PortionPrice;
    var lineTotal = unitPrice * line.Quantity;
    order.Items.Add(new FoodOrderItem
    {
      ProductId = line.Item.Id,
      ProductName = line.Item.Name,
      UnitPrice = unitPrice,
      Quantity = line.Quantity,
      LineTotal = lineTotal,
    });
    order.ItemCustomizations.Add(new OrderItemCustomization
    {
      ProductId = productId,
      SpiceLevel = line.Customization.SpiceLevel,
      NoOnionGarlic = line.Customization.NoOnionGarlic,
      AddOn = line.Customization.AddOn,
      AddOnPrice = line.Customization.AddOnPrice,
      PortionSize = line.Customization.PortionSize,
      PortionPrice = line.Customization.PortionPrice,
      Note = line.Customization.Note,
    });
  }

  order.StatusUpdates.Add(new OrderStatusUpdate
  {
    Status = "Confirmed",
    Note = "We received your order and will begin preparing it shortly.",
    UpdatedUtc = now,
  });
  order.Total = subtotal + deliveryFee - discount;
  database.Orders.Add(order);

  if (request.SaveAddress && fulfilmentType == "Delivery")
  {
    var addressLabel = string.IsNullOrWhiteSpace(request.AddressLabel)
      ? request.DeliveryType!.Trim()
      : request.AddressLabel.Trim();
    addressLabel = addressLabel.Length > 30 ? addressLabel[..30] : addressLabel;
    var savedAddress = await database.SavedAddresses.SingleOrDefaultAsync(
      address => address.UserId == userId.Value && address.Label == addressLabel,
      cancellationToken);

    if (savedAddress is null)
    {
      savedAddress = new SavedAddress
      {
        UserId = userId.Value,
        Label = addressLabel,
        IsDefault = !await database.SavedAddresses.AnyAsync(address => address.UserId == userId.Value, cancellationToken),
      };
      database.SavedAddresses.Add(savedAddress);
    }

    savedAddress.Address = request.DeliveryAddress!.Trim();
    savedAddress.Pincode = request.Pincode!.Trim();
    savedAddress.DeliveryType = request.DeliveryType!.Trim();
    savedAddress.UpdatedUtc = now;
  }

  await database.SaveChangesAsync(cancellationToken);

  return Results.Created($"/api/orders/{order.Id}", ToOrderResponse(order));
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapGet("/api/orders", async (
  HomeFoodDbContext database,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();

  var orders = await database.Orders
    .AsNoTracking()
    .Where(order => order.UserId == userId.Value)
    .OrderByDescending(order => order.CreatedUtc)
    .Take(25)
    .Include(order => order.Items)
    .Include(order => order.CheckoutDetails)
    .Include(order => order.ItemCustomizations)
    .Include(order => order.StatusUpdates)
    .Include(order => order.Review)
    .ToListAsync(cancellationToken);

  return Results.Ok(orders.Select(ToOrderResponse));
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapGet("/api/orders/{orderId:int}/tracking", async (
  int orderId,
  HomeFoodDbContext database,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();

  var order = await database.Orders
    .AsNoTracking()
    .Where(item => item.Id == orderId && item.UserId == userId.Value)
    .Include(item => item.CheckoutDetails)
    .Include(item => item.StatusUpdates)
    .SingleOrDefaultAsync(cancellationToken);
  if (order is null) return Results.NotFound(new { message = "We could not find that order." });

  return Results.Ok(BuildTrackingResponse(order));
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapPut("/api/orders/{orderId:int}/review", async (
  int orderId,
  OrderReviewRequest? request,
  HomeFoodDbContext database,
  IAntiforgery antiforgery,
  HttpContext context,
  CancellationToken cancellationToken) =>
{
  try
  {
    await antiforgery.ValidateRequestAsync(context);
  }
  catch (AntiforgeryValidationException)
  {
    return Results.Json(new { message = "Your security token expired. Please refresh the page and try again." }, statusCode: StatusCodes.Status400BadRequest);
  }

  if (request is null || request.Rating is < 1 or > 5)
    return Results.ValidationProblem(new Dictionary<string, string[]> { ["rating"] = ["Choose a rating from 1 to 5 stars."] });
  if (request.Comment?.Trim().Length > 300)
    return Results.ValidationProblem(new Dictionary<string, string[]> { ["comment"] = ["Your feedback must be 300 characters or fewer."] });

  var userId = GetCurrentUserId(context);
  if (userId is null) return Results.Unauthorized();
  var order = await database.Orders.SingleOrDefaultAsync(
    item => item.Id == orderId && item.UserId == userId.Value,
    cancellationToken);
  if (order is null) return Results.NotFound(new { message = "We could not find that order." });

  var now = DateTimeOffset.UtcNow;
  var review = await database.OrderReviews.SingleOrDefaultAsync(item => item.OrderId == order.Id, cancellationToken);
  if (review is null)
  {
    review = new OrderReview { OrderId = order.Id, CreatedUtc = now };
    database.OrderReviews.Add(review);
  }

  review.Rating = request.Rating;
  review.Comment = string.IsNullOrWhiteSpace(request.Comment) ? null : request.Comment.Trim();
  review.UpdatedUtc = now;
  await database.SaveChangesAsync(cancellationToken);

  return Results.Ok(new { rating = review.Rating, comment = review.Comment, updatedUtc = review.UpdatedUtc });
})
  .RequireAuthorization()
  .RequireRateLimiting("orders");

app.MapCustomerAssistant();
app.Run();

static int? GetCurrentUserId(HttpContext context) =>
  int.TryParse(context.User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var userId)
    ? userId
    : null;

static string SafeSignInReturnUrl(string? requested)
{
  if (string.IsNullOrWhiteSpace(requested) || !requested.StartsWith('/') ||
      requested.StartsWith("//", StringComparison.Ordinal) || requested.Contains('\\') ||
      requested.Any(char.IsControl)) return "/home.html";
  var baseUri = new Uri("https://local.invalid/");
  if (!Uri.TryCreate(baseUri, requested, out var destination) || destination.Host != baseUri.Host)
    return "/home.html";
  var allowedPages = new[] { "/home.html", "/menu.html", "/order.html", "/profile.html" };
  return allowedPages.Contains(destination.AbsolutePath, StringComparer.OrdinalIgnoreCase)
    ? destination.PathAndQuery + destination.Fragment
    : "/home.html";
}

static Dictionary<string, string[]> ValidateOrder(CreateOrderRequest? request)
{
  var errors = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
  if (request is null)
  {
    errors["order"] = ["Enter your delivery details and choose at least one item."];
    return errors;
  }

  var customerName = request.CustomerName?.Trim();
  if (string.IsNullOrWhiteSpace(customerName) || customerName.Length > 100)
    errors["customerName"] = ["Enter your name using 100 characters or fewer."];

  var phone = request.Phone?.Trim();
  if (string.IsNullOrWhiteSpace(phone) || phone.Length != 10 || !phone.All(char.IsDigit))
    errors["phone"] = ["Enter a valid 10-digit phone number."];

  var fulfilmentType = request.FulfilmentType?.Trim();
  if (fulfilmentType is not ("Delivery" or "Pickup"))
    errors["fulfilmentType"] = ["Choose delivery or pickup."];

  if (fulfilmentType == "Delivery")
  {
    var address = request.DeliveryAddress?.Trim();
    if (string.IsNullOrWhiteSpace(address) || address.Length is < 8 or > 500)
      errors["deliveryAddress"] = ["Enter a delivery address between 8 and 500 characters."];

    var pincode = request.Pincode?.Trim();
    if (string.IsNullOrWhiteSpace(pincode) || pincode.Length != 6 || !pincode.All(char.IsDigit))
      errors["pincode"] = ["Enter a valid 6-digit pincode."];

    var deliveryType = request.DeliveryType?.Trim();
    if (deliveryType is not ("Home" or "Office"))
      errors["deliveryType"] = ["Choose Home or Office for delivery."];
  }

  var paymentMethod = request.PaymentMethod?.Trim();
  if (paymentMethod is not ("Cash on delivery" or "UPI"))
    errors["paymentMethod"] = ["Choose Cash on delivery or UPI."];

  var scheduleMode = request.ScheduleMode?.Trim();
  if (scheduleMode is not ("Now" or "Scheduled"))
    errors["scheduleMode"] = ["Choose now or a scheduled time."];

  if (request.DeliverySlot?.Trim().Length > 100)
    errors["deliverySlot"] = ["Choose a valid delivery slot."];

  if (request.CouponCode?.Trim().Length > 40)
    errors["couponCode"] = ["Offer code must be 40 characters or fewer."];

  if (request.AddressLabel?.Trim().Length > 30)
    errors["addressLabel"] = ["Saved address label must be 30 characters or fewer."];

  if (request.SpecialInstructions?.Trim().Length > 500)
    errors["specialInstructions"] = ["Special instructions must be 500 characters or fewer."];

  if (request.Items is null || request.Items.Count == 0)
    errors["items"] = ["Add at least one item to your cart before placing an order."];
  else if (request.Items.Count > 25)
    errors["items"] = ["Your cart contains too many different items."];
  else if (request.Items.Any(item => item.Quantity is < 1 or > 99))
    errors["items"] = ["Choose between 1 and 99 of each menu item."];
  else if (request.Items.Any(item => !OrderingRules.IsKnownSpiceLevel(item.Customization?.SpiceLevel)
    || !OrderingRules.IsKnownAddOn(item.Customization?.AddOn)
    || !OrderingRules.IsKnownPortionSize(item.Customization?.PortionSize)
    || item.Customization?.Note?.Trim().Length > 180))
    errors["items"] = ["One of the dish customisations is not valid. Refresh the page and try again."];

  return errors;
}

static object ToOrderResponse(FoodOrder order) => new
{
  id = order.Id,
  status = order.Status,
  total = order.Total,
  createdUtc = order.CreatedUtc,
  customerName = order.CustomerName,
  deliveryType = order.DeliveryType,
  fulfilmentType = order.CheckoutDetails?.FulfilmentType ?? "Delivery",
  paymentMethod = order.CheckoutDetails?.PaymentMethod ?? "Cash on delivery",
  scheduledForUtc = order.CheckoutDetails?.ScheduledForUtc,
  deliverySlot = order.CheckoutDetails?.DeliverySlot,
  subtotal = order.CheckoutDetails?.Subtotal ?? order.Total,
  deliveryFee = order.CheckoutDetails?.DeliveryFee ?? 0m,
  discount = order.CheckoutDetails?.Discount ?? 0m,
  couponCode = order.CheckoutDetails?.CouponCode,
  estimatedArrivalUtc = order.CheckoutDetails?.EstimatedArrivalUtc,
  items = order.Items.Select(item => new
  {
    productId = item.ProductId,
    productName = item.ProductName,
    unitPrice = item.UnitPrice,
    quantity = item.Quantity,
    lineTotal = item.LineTotal,
  }),
  customizations = order.ItemCustomizations.Select(item => new
  {
    productId = item.ProductId,
    spiceLevel = item.SpiceLevel,
    noOnionGarlic = item.NoOnionGarlic,
    addOn = item.AddOn,
    portionSize = item.PortionSize,
    note = item.Note,
  }),
  tracking = BuildTrackingResponse(order),
  review = order.Review is null ? null : new
  {
    rating = order.Review.Rating,
    comment = order.Review.Comment,
    updatedUtc = order.Review.UpdatedUtc,
  },
};

static object BuildTrackingResponse(FoodOrder order)
{
  var isPickup = string.Equals(order.CheckoutDetails?.FulfilmentType, "Pickup", StringComparison.OrdinalIgnoreCase);
  var steps = isPickup
    ? new[] { "Confirmed", "Preparing", "Ready for pickup", "Collected" }
    : new[] { "Confirmed", "Preparing", "Out for delivery", "Delivered" };
  var currentStatus = string.IsNullOrWhiteSpace(order.Status) ? "Confirmed" : order.Status;
  var currentIndex = GetTrackingStepIndex(currentStatus, isPickup);
  var start = order.CheckoutDetails?.ScheduledForUtc ?? order.CreatedUtc;
  var estimatedArrival = order.CheckoutDetails?.EstimatedArrivalUtc
    ?? start.AddMinutes(isPickup ? OrderingRules.EstimatedPickupMinutes : OrderingRules.EstimatedDeliveryMinutes);

  return new
  {
    currentStatus,
    estimatedArrivalUtc = estimatedArrival,
    steps = steps.Select((label, index) => new
    {
      label,
      state = index < currentIndex ? "complete" : index == currentIndex ? "current" : "upcoming",
      expectedUtc = index == 0 ? start : start.AddMinutes((isPickup ? 7 : 10) * index),
    }),
    updates = order.StatusUpdates
      .OrderByDescending(update => update.UpdatedUtc)
      .Select(update => new { status = update.Status, note = update.Note, updatedUtc = update.UpdatedUtc }),
  };
}

static int GetTrackingStepIndex(string status, bool isPickup) => status.Trim().ToLowerInvariant() switch
{
  "placed" or "confirmed" => 0,
  "preparing" => 1,
  "ready for pickup" or "out for delivery" or "on the way" => 2,
  "collected" or "delivered" => 3,
  _ => 0,
};

static async Task SignInUserAsync(HttpContext context, AppUser user)
{
  var claims = new[]
  {
    new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
    new Claim(ClaimTypes.Name, user.DisplayName),
  };
  var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
  var principal = new ClaimsPrincipal(identity);

  await context.SignInAsync(
    CookieAuthenticationDefaults.AuthenticationScheme,
    principal,
    new AuthenticationProperties
    {
      AllowRefresh = true,
      IsPersistent = true,
      ExpiresUtc = DateTimeOffset.UtcNow.AddDays(7),
    });
}
