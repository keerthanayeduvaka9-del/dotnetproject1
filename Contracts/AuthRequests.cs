namespace HomeFood.Contracts;

public sealed record RegisterRequest(string? Name, string? Identifier, string? Password);

public sealed record LoginRequest(string? Identifier, string? Password);

public sealed record PasswordResetRequest(string? Email);

public sealed record CompletePasswordResetRequest(string? Email, string? Otp, string? NewPassword);

public sealed record AuthResponse(string? Id, string Name)
{
  public static AuthResponse From(HomeFood.Models.AppUser user) =>
    new(user.Id.ToString(), user.DisplayName);
}
