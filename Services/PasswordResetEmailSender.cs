using System.Net;
using System.Net.Mail;
using Microsoft.Extensions.Options;

namespace HomeFood.Services;

public interface IPasswordResetEmailSender
{
  bool IsConfigured { get; }

  Task SendCodeAsync(string recipientEmail, string code, CancellationToken cancellationToken);
}

public sealed class PasswordResetEmailSender(IOptions<SmtpOptions> options) : IPasswordResetEmailSender
{
  public bool IsConfigured => options.Value.IsConfigured;

  public async Task SendCodeAsync(string recipientEmail, string code, CancellationToken cancellationToken)
  {
    var smtp = options.Value;
    if (!smtp.IsConfigured)
    {
      throw new InvalidOperationException("SMTP is not configured.");
    }

    using var message = new MailMessage
    {
      From = new MailAddress(smtp.FromEmail, smtp.FromName),
      Subject = "Your Keerthan's Home Food password reset code",
      Body = $"Your password reset code is: {code}\n\nIt expires in 10 minutes. Never share this code with anyone. If you did not request a password reset, you can safely ignore this email.",
      IsBodyHtml = false,
    };
    message.To.Add(new MailAddress(recipientEmail));

    using var client = new SmtpClient(smtp.Host, smtp.Port)
    {
      DeliveryMethod = SmtpDeliveryMethod.Network,
      EnableSsl = smtp.EnableSsl,
      UseDefaultCredentials = false,
    };

    if (!string.IsNullOrWhiteSpace(smtp.Username))
    {
      client.Credentials = new NetworkCredential(smtp.Username, smtp.Password);
    }

    await client.SendMailAsync(message).WaitAsync(cancellationToken);
  }
}
