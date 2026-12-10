using System.ComponentModel.DataAnnotations;
using HomeFood.Contracts;

namespace HomeFood.Services;

public sealed record NormalizedIdentifier(string DisplayValue, string Value);

public static class AuthValidator
{
  private static readonly EmailAddressAttribute EmailValidator = new();

  public static Dictionary<string, string[]> ValidateRegistration(RegisterRequest? request)
  {
    var errors = ValidateLogin(new LoginRequest(request?.Identifier, request?.Password));

    var name = request?.Name?.Trim();
    if (string.IsNullOrWhiteSpace(name))
    {
      errors["name"] = ["Enter your name."];
    }
    else if (name.Length > 100)
    {
      errors["name"] = ["Your name must be 100 characters or fewer."];
    }

    return errors;
  }

  public static Dictionary<string, string[]> ValidateLogin(LoginRequest? request)
  {
    var errors = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);

    try
    {
      _ = NormalizeIdentifier(request?.Identifier);
    }
    catch (ArgumentException exception)
    {
      errors["identifier"] = [exception.Message];
    }

    var password = request?.Password;
    if (string.IsNullOrWhiteSpace(password) || password.Length < 8)
    {
      errors["password"] = ["Enter a password with at least 8 characters."];
    }
    else if (password.Length > 128)
    {
      errors["password"] = ["Your password must be 128 characters or fewer."];
    }

    return errors;
  }

  public static Dictionary<string, string[]> ValidatePasswordResetRequest(PasswordResetRequest? request)
  {
    var errors = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);

    try
    {
      _ = NormalizeIdentifier(request?.Email);
    }
    catch (ArgumentException exception)
    {
      errors["email"] = [exception.Message];
    }

    return errors;
  }

  public static Dictionary<string, string[]> ValidatePasswordResetCompletion(CompletePasswordResetRequest? request)
  {
    var errors = ValidatePasswordResetRequest(
      request is null ? null : new PasswordResetRequest(request.Email));

    var otp = request?.Otp?.Trim();
    if (string.IsNullOrWhiteSpace(otp) || otp.Length != 6 || !otp.All(char.IsDigit))
    {
      errors["otp"] = ["Enter the 6-digit verification code."];
    }

    var newPassword = request?.NewPassword;
    if (string.IsNullOrWhiteSpace(newPassword) || newPassword.Length < 8)
    {
      errors["newPassword"] = ["Enter a new password with at least 8 characters."];
    }
    else if (newPassword.Length > 128)
    {
      errors["newPassword"] = ["Your new password must be 128 characters or fewer."];
    }

    return errors;
  }

  public static NormalizedIdentifier NormalizeEmail(string? email)
  {
    var normalizedIdentifier = NormalizeIdentifier(email);
    if (!normalizedIdentifier.Value.StartsWith("email:", StringComparison.Ordinal))
    {
      throw new ArgumentException("Enter the email address connected to your account.");
    }

    return normalizedIdentifier;
  }

  public static NormalizedIdentifier NormalizeIdentifier(string? identifier)
  {
    var value = identifier?.Trim();
    if (string.IsNullOrWhiteSpace(value))
    {
      throw new ArgumentException("Enter your email address or mobile phone number.");
    }

    if (value.Length > 254)
    {
      throw new ArgumentException("Enter a valid email address or mobile phone number.");
    }

    if (value.Contains('@'))
    {
      var normalizedEmail = value.ToLowerInvariant();
      if (!EmailValidator.IsValid(normalizedEmail))
      {
        throw new ArgumentException("Enter a valid email address.");
      }

      return new NormalizedIdentifier(value, $"email:{normalizedEmail}");
    }

    var hasOnlyPhoneCharacters = value.All(character =>
      char.IsDigit(character) || character is '+' or '-' or ' ' or '(' or ')');
    var digits = new string(value.Where(char.IsDigit).ToArray());

    if (!hasOnlyPhoneCharacters || digits.Length is < 10 or > 15)
    {
      throw new ArgumentException("Enter a valid email address or 10 to 15 digit mobile phone number.");
    }

    return new NormalizedIdentifier(value, $"phone:{digits}");
  }
}
