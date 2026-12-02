import nodemailer from 'nodemailer';
import QRCode from 'qrcode';

let transport;

function getTransport() {
  const host = process.env.SMTP_HOST;
  const from = process.env.SMTP_FROM;
  const user = process.env.SMTP_USER;
  const password = process.env.SMTP_PASSWORD;

  if (Boolean(user) !== Boolean(password)) {
    throw new Error('SMTP_USER and SMTP_PASSWORD must both be configured');
  }
  if (Boolean(host) !== Boolean(from)) {
    throw new Error('SMTP_HOST and SMTP_FROM must both be configured');
  }
  if (!host) return null;

  const port = Number(process.env.SMTP_PORT ?? 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid TCP port');
  }

  if (!transport) {
    transport = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE === 'true' || (process.env.SMTP_SECURE !== 'false' && port === 465),
      ...(user ? { auth: { user, pass: password } } : {}),
    });
  }

  return { transport, from };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

export async function sendTicketEmail({ event, registration, qrDataUrl }) {
  const configured = getTransport();
  if (!configured) {
    return { sent: false, message: 'Email is not configured. Save the ticket shown here.' };
  }

  const { transport: mailer, from } = configured;
  const eventTitle = String(event.title).replace(/[\r\n]+/g, ' ').trim();
  const safeName = escapeHtml(registration.attendee_name);
  const safeTitle = escapeHtml(event.title);
  const status = registration.status === 'waitlisted' ? 'Waitlisted' : 'Confirmed';
  const qr = Buffer.from(qrDataUrl.split(',')[1], 'base64');

  await mailer.sendMail({
    from,
    to: registration.attendee_email,
    subject: `Your ${eventTitle} ticket`,
    text: `Hi ${registration.attendee_name},\n\nYour RSVP for ${event.title} is ${status.toLowerCase()}.\nTicket code: ${registration.ticket_code}\n\nShow the attached QR code at the door.`,
    html: `<p>Hi ${safeName},</p><p>Your RSVP for <strong>${safeTitle}</strong> is ${status.toLowerCase()}.</p><p>Ticket code: <strong>${escapeHtml(registration.ticket_code)}</strong></p><p>Show this QR code at the door:</p><img src="cid:event-ticket-qr" width="240" height="240" alt="Ticket QR code">`,
    attachments: [{ filename: 'ticket-qr.png', content: qr, contentType: 'image/png', cid: 'event-ticket-qr' }],
  });

  return { sent: true, message: 'Ticket email sent.' };
}

export function ticketQrDataUrl(code) {
  return QRCode.toDataURL(code, {
    margin: 1,
    width: 480,
    errorCorrectionLevel: 'M',
    color: { dark: '#14120f', light: '#f7f4ec' },
  });
}

export async function deliverTicketEmail({ event, registration, qrDataUrl = null }) {
  const qr = qrDataUrl ?? (await ticketQrDataUrl(registration.ticket_code));
  try {
    const emailDelivery = await sendTicketEmail({ event, registration, qrDataUrl: qr });
    return { qrDataUrl: qr, emailDelivery };
  } catch (error) {
    console.error('Ticket email delivery failed:', error);
    return {
      qrDataUrl: qr,
      emailDelivery: {
        sent: false,
        message: 'RSVP saved, but ticket email could not be sent. Save the ticket shown here.',
      },
    };
  }
}

export function isMailConfigured() {
  return Boolean(getTransport());
}

const KIND_LABELS = {
  info: 'Event update',
  success: 'Good news',
  warning: 'Heads up',
  alert: 'Important update',
};

export async function deliverAnnouncementEmails({ event, recipients, title, body = null, kind = 'info' }) {
  const uniqueRecipients = [];
  const seen = new Set();
  for (const recipient of recipients ?? []) {
    const email = String(recipient?.attendee_email ?? '').trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    uniqueRecipients.push({ ...recipient, attendee_email: email });
  }

  let configured;
  try {
    configured = getTransport();
  } catch (error) {
    console.error('SMTP configuration error:', error);
    return {
      configured: false,
      sent: 0,
      failed: uniqueRecipients.length,
      total: uniqueRecipients.length,
      message: error.message,
    };
  }

  if (!configured) {
    return {
      configured: false,
      sent: 0,
      failed: 0,
      total: uniqueRecipients.length,
      message: uniqueRecipients.length
        ? `Email is not configured. ${uniqueRecipients.length} guest${uniqueRecipients.length === 1 ? '' : 's'} could not be emailed.`
        : 'Nobody is registered yet.',
    };
  }

  if (uniqueRecipients.length === 0) {
    return { configured: true, sent: 0, failed: 0, total: 0, message: 'Nobody is registered yet.' };
  }

  const { transport: mailer, from } = configured;
  const cleanTitle = String(title ?? '').replace(/[\r\n]+/g, ' ').trim();
  const cleanEventTitle = String(event?.title ?? 'your event').replace(/[\r\n]+/g, ' ').trim();
  const kindLabel = KIND_LABELS[kind] ?? KIND_LABELS.info;
  const bodyText = body ? String(body).trim() : '';

  let sent = 0;
  let failed = 0;
  const BATCH_SIZE = 8;

  for (let start = 0; start < uniqueRecipients.length; start += BATCH_SIZE) {
    const batch = uniqueRecipients.slice(start, start + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map(async (recipient) => {
        const safeName = escapeHtml(recipient.attendee_name || 'Guest');
        const safeBody = bodyText ? `<p>${escapeHtml(bodyText).replace(/\r?\n/g, '<br>')}</p>` : '';
        const text = [
          `Hi ${recipient.attendee_name || 'Guest'},`,
          '',
          `${kindLabel} for ${cleanEventTitle}: ${cleanTitle}`,
          bodyText ? `\n${bodyText}` : '',
          recipient.ticket_code ? `\nYour ticket code: ${recipient.ticket_code}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        const html = [
          `<p>Hi ${safeName},</p>`,
          `<p><strong>${escapeHtml(kindLabel)} — ${escapeHtml(cleanEventTitle)}</strong></p>`,
          `<p><strong>${escapeHtml(cleanTitle)}</strong></p>`,
          safeBody,
          recipient.ticket_code ? `<p>Ticket code: <strong>${escapeHtml(recipient.ticket_code)}</strong></p>` : '',
        ].join('');

        await mailer.sendMail({
          from,
          to: recipient.attendee_email,
          subject: `${cleanEventTitle}: ${cleanTitle}`,
          text,
          html,
        });
      }),
    );

    results.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') {
        sent += 1;
      } else {
        failed += 1;
        console.error(
          `Announcement email delivery failed for ${batch[index].attendee_email}:`,
          outcome.reason,
        );
      }
    });
  }

  return {
    configured: true,
    sent,
    failed,
    total: uniqueRecipients.length,
    message:
      failed === 0
        ? `Sent email to ${sent} guest${sent === 1 ? '' : 's'}.`
        : `Sent ${sent} of ${uniqueRecipients.length} emails (${failed} failed).`,
  };
}
