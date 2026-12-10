namespace HomeFood.Models;

public sealed class FacebookIdentity
{
  public string Subject { get; set; } = string.Empty;
  public int UserId { get; set; }
  public AppUser User { get; set; } = null!;
}
