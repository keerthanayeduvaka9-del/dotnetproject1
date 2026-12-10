namespace HomeFood.Models;

public sealed class PasswordResetOtp
{
  public int Id { get; set; }

  public int UserId { get; set; }

  public string CodeHash { get; set; } = string.Empty;

  public int FailedAttempts { get; set; }

  public DateTimeOffset CreatedUtc { get; set; }

  public DateTimeOffset ExpiresUtc { get; set; }

  public DateTimeOffset? ConsumedUtc { get; set; }

  public AppUser User { get; set; } = null!;
}
