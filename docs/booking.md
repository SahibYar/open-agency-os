# Booking

**Cal.com closed its source on 15 April 2026.** What remains public is [Cal.diy](https://github.com/calcom/cal.diy) (MIT), which its maintainers recommend only for personal, non-production use, and which has no ready-made Docker image.

The `booking` profile runs `calcom/cal.com:v6.2.0`, the last public image. It gets no more security fixes. Treat it as a demo.

For real clients, use any hosted scheduler that can send webhooks, such as Cal.com's own cloud. The playbooks only need the webhooks:

| Send these events | To |
| --- | --- |
| Booking created, rescheduled, cancelled | `https://glue.DOMAIN/webhook/aperture-booking?token=WEBHOOK_TOKEN` |
| Booking created, rescheduled | `https://glue.DOMAIN/webhook/aperture-reminder?token=WEBHOOK_TOKEN` |
| Meeting ended | `https://glue.DOMAIN/webhook/aperture-booking-done?token=WEBHOOK_TOKEN` |

On ARM servers set `CALCOM_VERSION=v6.2.0-arm`.
