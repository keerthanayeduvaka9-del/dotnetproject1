namespace HomeFood.Services;

public sealed class SmtpOptions
{
  public const string SectionName = "Smtp";

  public string Host { get; init; } = string.Empty;

  public int Port { get; init; } = 587;

  public bool EnableSsl { get; init; } = true;

  public string Username { get; init; } = string.Empty;

  public string Password { get; init; } = string.Empty;

  public string FromEmail { get; init; } = string.Empty;

  public string FromName { get; init; } = "Keerthan's Home Food";

  public bool IsConfigured =>
    !string.IsNullOrWhiteSpace(Host)
    && Port is > 0 and <= 65535
    && !string.IsNullOrWhiteSpace(FromEmail);
}
