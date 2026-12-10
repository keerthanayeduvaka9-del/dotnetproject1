using System.Net.Http.Headers;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;

namespace HomeFood.Services;

public sealed class SmsOptions
{
  public const string SectionName = "Sms";
  public string AccountSid { get; init; } = string.Empty;
  public string AuthToken { get; init; } = string.Empty;
  public string FromNumber { get; init; } = string.Empty;
  public string DefaultCountryCode { get; init; } = string.Empty;

  public bool IsConfigured => Regex.IsMatch(AccountSid, "^AC[0-9a-fA-F]{32}$")
    && !string.IsNullOrWhiteSpace(AuthToken)
    && Regex.IsMatch(FromNumber, @"^\+[1-9][0-9]{1,14}$")
    && Regex.IsMatch(DefaultCountryCode, @"^\+[1-9][0-9]{0,2}$");
}

public interface IPasswordResetSmsSender
{
  bool IsConfigured { get; }
  Task SendCodeAsync(string phoneDigits, string code, CancellationToken cancellationToken);
}

public sealed class PasswordResetSmsSender(IOptions<SmsOptions> options) : IPasswordResetSmsSender
{
  private static readonly HttpClient Client = new();
  public bool IsConfigured => options.Value.IsConfigured;

  public async Task SendCodeAsync(string phoneDigits, string code, CancellationToken cancellationToken)
  {
    var sms = options.Value;
    if (!sms.IsConfigured) throw new InvalidOperationException("SMS is not configured.");
    if (!Regex.IsMatch(phoneDigits, "^[0-9]{10,15}$")) throw new ArgumentException("Invalid phone number.");

    // Existing accounts store digits as entered. Local 10-digit numbers use the configured country code.
    var recipient = phoneDigits.Length == 10 ? sms.DefaultCountryCode + phoneDigits : "+" + phoneDigits;
    if (!Regex.IsMatch(recipient, @"^\+[1-9][0-9]{1,14}$")) throw new ArgumentException("Invalid international phone number.");

    using var request = new HttpRequestMessage(HttpMethod.Post,
      $"https://api.twilio.com/2010-04-01/Accounts/{sms.AccountSid}/Messages.json");
    request.Headers.Authorization = new AuthenticationHeaderValue("Basic",
      Convert.ToBase64String(Encoding.UTF8.GetBytes($"{sms.AccountSid}:{sms.AuthToken}")));
    request.Content = new FormUrlEncodedContent(new Dictionary<string, string>
    {
      ["To"] = recipient,
      ["From"] = sms.FromNumber,
      ["Body"] = $"Your Keerthan's Home Food password reset code is {code}. It expires in 10 minutes. Never share this code.",
    });
    using var response = await Client.SendAsync(request, cancellationToken);
    if (!response.IsSuccessStatusCode) throw new HttpRequestException("SMS provider rejected the request.");
  }
}
