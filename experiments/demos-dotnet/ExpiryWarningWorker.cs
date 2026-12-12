using System.Globalization;
using System.Net;
using System.Net.Mail;
using Npgsql;

namespace Demos.Pilot;

internal sealed record ExpiryWarningSettings(int LeadSeconds, string Host, int Port, MailAddress From,
    NetworkCredential? Credentials)
{
    internal static ExpiryWarningSettings? Read(IConfiguration configuration, RegisteredExpiryPolicy expiry)
    {
        var lead = configuration.GetValue<int>("DemosEngine:WarningSeconds");
        var smtp = configuration.GetSection("DemosRegistration:Smtp");
        if (lead == 0 && string.IsNullOrWhiteSpace(smtp["Host"])) return null;
        var port = smtp.GetValue("Port", 587);
        var username = smtp["Username"];
        var password = smtp["Password"];
        if (lead < 0 || lead >= expiry.LifetimeSeconds || port is < 1 or > 65535 ||
            smtp["Host"] is not { Length: > 0 } host || !MailAddress.TryCreate(smtp["From"], out var from) ||
            (string.IsNullOrWhiteSpace(username) != string.IsNullOrWhiteSpace(password)))
            throw new InvalidOperationException("Expiry warnings require a lead time and a valid SMTP configuration.");
        return new(lead, host, port, from, string.IsNullOrWhiteSpace(username) ? null : new(username, password));
    }
}

internal sealed class ExpiryWarningWorker(DemoQueue queue, ExpiryWarningSettings settings,
    ILogger<ExpiryWarningWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                if (await queue.ClaimExpiryNoticeAsync(settings.LeadSeconds, stoppingToken) is { } notice &&
                    await queue.IsExpiryNoticeCurrentAsync(notice, stoppingToken))
                {
                    await SendAsync(notice, stoppingToken);
                    await queue.MarkExpiryNoticeSentAsync(notice, stoppingToken);
                }
            }
            catch (SmtpException)
            {
                logger.LogWarning("Expiry warning submission failed. The warning is eligible for retry.");
            }
            catch (OperationCanceledException) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Expiry warning submission timed out. The warning is eligible for retry.");
            }
            catch (NpgsqlException error) when (error.IsTransient)
            {
                logger.LogWarning("Expiry warning storage is temporarily unavailable.");
            }
        }
    }

    private async Task SendAsync(ExpiryNotice notice, CancellationToken ct)
    {
        using var client = new SmtpClient(settings.Host, settings.Port)
        {
            EnableSsl = true, UseDefaultCredentials = false, Credentials = settings.Credentials
        };
        var expiration = notice.ExpiresAt.ToString("yyyy-MM-dd HH:mm:ss 'UTC'", CultureInfo.InvariantCulture);
        using var message = new MailMessage(settings.From, new MailAddress(notice.Email))
        {
            Subject = "Your ERPUnity Odoo demo is about to expire",
            Body = $"Demo {notice.Id} is scheduled to stop at {expiration}.\n\n" +
                $"Sign in to ERPUnity Demos to check your extension options.\n" +
                $"https://{AdministratorPortal.PublicHost}/orders/{notice.Id}"
        };
        message.Headers.Add("Message-ID", $"<expiry-{notice.Id:N}-{notice.ExpiresAt.Ticks}@{settings.From.Host}>");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(6));
        await client.SendMailAsync(message, deadline.Token);
    }
}
