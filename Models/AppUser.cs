namespace HomeFood.Models;

public sealed class AppUser
{
  public int Id { get; set; }

  public string DisplayName { get; set; } = string.Empty;

  public string Identifier { get; set; } = string.Empty;

  public string NormalizedIdentifier { get; set; } = string.Empty;

  public string PasswordHash { get; set; } = string.Empty;

  public DateTimeOffset CreatedUtc { get; set; }
}
