# Keerthan's Home Food

This site uses ASP.NET Core and XAMPP MySQL/MariaDB for account registration and sign-in.

## Run it

1. Start **MySQL** in the XAMPP Control Panel.
2. Run `dotnet restore`.
3. Run `dotnet run`.
4. Open [http://localhost:5088](http://localhost:5088).

The first screen is the sign-in page. The app automatically creates the `keerthans_home_food` database and its `Users` table on first start. Registering stores the account in that MySQL database, and successful registration or sign-in takes the visitor to the menu.

The default XAMPP connection in `appsettings.json` is `root` with an empty password on port `3306`. Update that connection string if your local MySQL setup uses different credentials.

Do not open `login.html` with `file://`; use the ASP.NET local URL so the browser can reach the authentication API.

For an easier start on Windows, double-click `START-WEBSITE.cmd`, keep its window open, and then open `http://localhost:5088`.

## Google sign-in setup

The Google button needs an OAuth client for this application. Until it is configured, email and password sign-in continues to work and the Google button explains that it is unavailable.

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project and configure the Google Auth Platform consent screen. If the app is in testing mode, add the Google accounts you want to test as test users.
2. Create an OAuth client ID of type **Web application**. Add `http://localhost:5088/signin-google` as an authorized redirect URI. Use `localhost:5088` consistently when opening the site.
3. In PowerShell, set the client ID and secret in the same window used to start the site. Replace the placeholders locally; do not put the secret in source files or share it in chat:

```powershell
$env:Authentication__Google__ClientId = "YOUR_CLIENT_ID"
$env:Authentication__Google__ClientSecret = "YOUR_CLIENT_SECRET"
dotnet run --launch-profile HomeFood
```

Stop any earlier running copy of the site before starting it with these settings. Google sign-in creates a separate account for a new verified Google email. If an existing password account uses the same email, sign in with its password; it is not linked automatically. A deployed site needs its own HTTPS redirect URI registered with Google.

## Facebook sign-in setup

The Facebook button requires a Meta app with Facebook Login configured. Until its credentials are configured, the button displays an unavailable message and the other sign-in methods still work.

1. Create an app in [Meta for Developers](https://developers.facebook.com/) and configure Facebook Login. Register the exact callback URL for the site under Valid OAuth Redirect URIs. For the local HTTP launch profile it is `http://localhost:5088/signin-facebook`; if Meta requires HTTPS for your app, use an HTTPS development URL and register that URL with `/signin-facebook` instead. For a deployed site, register its public HTTPS callback.
2. Set the app ID and secret in the PowerShell window used to start the website. Keep the secret private and do not commit it to the project:

```powershell
$env:Authentication__Facebook__AppId = "YOUR_APP_ID"
$env:Authentication__Facebook__AppSecret = "YOUR_APP_SECRET"
dotnet run --launch-profile HomeFood
```

Stop any earlier running copy first. Meta may restrict development-mode login to people with roles on the app. Facebook accounts are stored separately; an existing account is never linked automatically by email. Facebook-created accounts sign in through Facebook and cannot use the email password-reset flow.

## Password reset setup

Forgot-password sends a one-time, six-digit code to the email address or phone number used when the account was registered. Email and SMS can be configured independently. Enter the same number format used at registration when requesting a code.

Configure an SMTP provider before testing it. Do not commit your real password or app password to source control. Set these values as environment variables in the terminal where you run the site:

```powershell
$env:Smtp__Host = "smtp.your-provider.com"
$env:Smtp__Port = "587"
$env:Smtp__EnableSsl = "true"
$env:Smtp__Username = "your-smtp-username"
$env:Smtp__Password = "your-smtp-app-password"
$env:Smtp__FromEmail = "your-verified-sender@example.com"
$env:Smtp__FromName = "Keerthan's Home Food"
dotnet run
```

For Gmail, use `smtp.gmail.com`, port `587`, and an app password—not your normal Gmail password. The reset code expires after 10 minutes, can be used once, and is locked after five incorrect attempts.

For SMS, configure a Twilio account and an SMS-capable sender, then set the following environment variables before starting the site. The default country code applies only to numbers registered as 10 digits; use `+91` for India. Longer numbers are treated as already containing a country code. Do not commit or share your auth token.

```powershell
$env:Sms__AccountSid = "YOUR_TWILIO_ACCOUNT_SID"
$env:Sms__AuthToken = "YOUR_TWILIO_AUTH_TOKEN"
$env:Sms__FromNumber = "+YOUR_TWILIO_NUMBER"
$env:Sms__DefaultCountryCode = "+91"
dotnet run --launch-profile HomeFood
```

Twilio charges for SMS, and sending to India may require additional sender or template registration depending on the route. See [Twilio's India SMS guidelines](https://www.twilio.com/en-us/guidelines/in/sms). Restart the app after changing these settings. Codes expire after 10 minutes, can be used once, and are locked after five incorrect attempts.
