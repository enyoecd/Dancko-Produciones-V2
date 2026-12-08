/**
 * Cloudflare Pages Function — POST /api/contact
 *
 * Envía el formulario de contacto a eventos@danckoproducciones.cl
 * y una copia automática de confirmación al correo del usuario.
 *
 * Variables de entorno en Cloudflare Pages (Settings -> Environment variables):
 *   Opción A (Resend - recomendado):
 *     - RESEND_API_KEY: clave API de Resend (re_...)
 *   Opción B (Brevo):
 *     - BREVO_API_KEY: clave API v3 de Brevo (xkeysib-...)
 *   Opcionales:
 *     - CONTACT_TO_EMAIL   (por defecto: eventos@danckoproducciones.cl)
 *     - CONTACT_FROM_EMAIL (por defecto: eventos@danckoproducciones.cl)
 *     - CONTACT_FROM_NAME  (por defecto: Dancko Producciones)
 */

const DEFAULT_TO = 'eventos@danckoproducciones.cl';
const DEFAULT_FROM_EMAIL = 'eventos@danckoproducciones.cl';
const DEFAULT_FROM_NAME = 'Dancko Producciones';

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function sendViaResend(apiKey, { fromName, fromEmail, to, replyTo, subject, html, text }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `${fromName} <${fromEmail}>`,
      to: [to],
      reply_to: replyTo || undefined,
      subject,
      html,
      text,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Resend error (${res.status}): ${errText}`);
  }
  return res.json();
}

async function sendViaBrevo(apiKey, { fromName, fromEmail, to, replyTo, subject, html, text }) {
  const payload = {
    sender: { name: fromName, email: fromEmail },
    to: [{ email: to }],
    subject,
    htmlContent: html,
    textContent: text,
  };
  if (replyTo) {
    payload.replyTo = { email: replyTo };
  }

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Brevo error (${res.status}): ${errText}`);
  }
  return res.json();
}

async function dispatchEmail(env, mail) {
  if (env.RESEND_API_KEY) {
    return sendViaResend(env.RESEND_API_KEY, mail);
  }
  if (env.BREVO_API_KEY) {
    return sendViaBrevo(env.BREVO_API_KEY, mail);
  }
  throw new Error('EMAIL_PROVIDER_NOT_CONFIGURED');
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, message: 'Formato de solicitud inválido.' }, 400);
  }

  // Honeypot anti-spam: si un bot llena el campo oculto "website", respondemos OK sin gastar envíos
  if (body.website && String(body.website).trim() !== '') {
    return jsonResponse({
      ok: true,
      message: 'Gracias por tu mensaje. Ha sido enviado correctamente.',
    });
  }

  const name = String(body.name || '').trim().slice(0, 120);
  const email = String(body.email || '').trim().slice(0, 160);
  const phoneRaw = String(body.phone || '').trim().slice(0, 30);
  const phone = phoneRaw && phoneRaw !== '+56' ? phoneRaw : 'No indicado';
  const subject = String(body.subject || '').trim().slice(0, 180);
  const message = String(body.message || '').trim().slice(0, 4000);

  if (!name || !email || !subject || !message) {
    return jsonResponse(
      { ok: false, message: 'Por favor, completa todos los campos obligatorios.' },
      400
    );
  }

  if (!isValidEmail(email)) {
    return jsonResponse(
      { ok: false, message: 'Por favor, ingresa un correo electrónico válido.' },
      400
    );
  }

  const toEmail = (env.CONTACT_TO_EMAIL || DEFAULT_TO).trim();
  const fromEmail = (env.CONTACT_FROM_EMAIL || DEFAULT_FROM_EMAIL).trim();
  const fromName = (env.CONTACT_FROM_NAME || DEFAULT_FROM_NAME).trim();

  const waDigits = phone.replace(/\D/g, '');
  const waLink = waDigits.length >= 9 ? `https://wa.me/${waDigits}` : '';

  const ownerHtml = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
      <div style="background:#0b1120;color:#dfc15e;padding:20px 24px;">
        <h2 style="margin:0;font-size:20px;">Nueva solicitud desde la web</h2>
        <p style="margin:6px 0 0;color:#e5e7eb;font-size:13px;">Dancko Producciones — Formulario de Contacto</p>
      </div>
      <div style="padding:24px;color:#1f2937;font-size:15px;line-height:1.6;">
        <p style="margin:0 0 12px;"><strong>Nombre:</strong> ${escapeHtml(name)}</p>
        <p style="margin:0 0 12px;"><strong>Correo:</strong> <a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></p>
        <p style="margin:0 0 12px;"><strong>Teléfono:</strong> ${escapeHtml(phone)}${waLink ? ` &nbsp;(<a href="${waLink}">Abrir WhatsApp</a>)` : ''}</p>
        <p style="margin:0 0 12px;"><strong>Asunto:</strong> ${escapeHtml(subject)}</p>
        <div style="margin-top:16px;padding:14px 16px;background:#f8fafc;border-left:4px solid #dfc15e;border-radius:4px;white-space:pre-wrap;">${escapeHtml(message)}</div>
      </div>
    </div>
  `;

  const ownerText = [
    'Nueva solicitud desde la web — Dancko Producciones',
    `Nombre: ${name}`,
    `Correo: ${email}`,
    `Teléfono: ${phone}`,
    `Asunto: ${subject}`,
    '',
    'Mensaje:',
    message,
  ].join('\n');

  const userHtml = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
      <div style="background:#0b1120;color:#dfc15e;padding:20px 24px;">
        <h2 style="margin:0;font-size:20px;">Hemos recibido tu solicitud</h2>
        <p style="margin:6px 0 0;color:#e5e7eb;font-size:13px;">Dancko Producciones — Antofagasta</p>
      </div>
      <div style="padding:24px;color:#1f2937;font-size:15px;line-height:1.6;">
        <p style="margin:0 0 14px;">Hola <strong>${escapeHtml(name)}</strong>,</p>
        <p style="margin:0 0 16px;">Gracias por escribirnos. Hemos recibido tu mensaje correctamente y nos pondremos en contacto contigo a la brevedad.</p>
        <p style="margin:0 0 8px;font-weight:700;color:#0b1120;">Resumen de tu solicitud:</p>
        <p style="margin:0 0 6px;"><strong>Asunto:</strong> ${escapeHtml(subject)}</p>
        <p style="margin:0 0 12px;"><strong>Teléfono informado:</strong> ${escapeHtml(phone)}</p>
        <div style="padding:14px 16px;background:#f8fafc;border-left:4px solid #dfc15e;border-radius:4px;white-space:pre-wrap;">${escapeHtml(message)}</div>
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:22px 0;">
        <p style="margin:0;font-size:13px;color:#4b5563;">
          <strong>Dancko Producciones</strong><br>
          España 5888, Antofagasta, Chile<br>
          WhatsApp: +56 9 8369 0847 / +56 9 9297 4820<br>
          Correo: eventos@danckoproducciones.cl
        </p>
      </div>
    </div>
  `;

  const userText = [
    `Hola ${name},`,
    '',
    'Gracias por escribir a Dancko Producciones. Hemos recibido tu solicitud y te responderemos a la brevedad.',
    '',
    `Asunto: ${subject}`,
    `Teléfono informado: ${phone}`,
    'Tu mensaje:',
    message,
    '',
    'Dancko Producciones — España 5888, Antofagasta, Chile',
    'WhatsApp: +56 9 8369 0847 | eventos@danckoproducciones.cl',
  ].join('\n');

  try {
    // 1. Envío principal al dueño (eventos@danckoproducciones.cl)
    await dispatchEmail(env, {
      fromName,
      fromEmail,
      to: toEmail,
      replyTo: email,
      subject: `Nueva consulta web: ${subject} (${name})`,
      html: ownerHtml,
      text: ownerText,
    });

    // 2. Copia automática al correo del usuario
    let copySent = false;
    if (email.toLowerCase() !== toEmail.toLowerCase()) {
      try {
        await dispatchEmail(env, {
          fromName,
          fromEmail,
          to: email,
          replyTo: toEmail,
          subject: `Copia de tu consulta en Dancko Producciones: ${subject}`,
          html: userHtml,
          text: userText,
        });
        copySent = true;
      } catch (copyErr) {
        console.error('Error enviando copia al usuario:', copyErr);
      }
    }

    return jsonResponse({
      ok: true,
      copySent,
      message: copySent
        ? '¡Mensaje enviado con éxito! Te enviamos una copia de confirmación a tu correo electrónico.'
        : '¡Mensaje enviado con éxito! Nos pondremos en contacto contigo a la brevedad.',
    });
  } catch (err) {
    if (err && err.message === 'EMAIL_PROVIDER_NOT_CONFIGURED') {
      return jsonResponse(
        {
          ok: false,
          message:
            'El servicio de correo aún no está configurado en Cloudflare (falta RESEND_API_KEY o BREVO_API_KEY).',
        },
        503
      );
    }
    console.error('Error enviando formulario de contacto:', err);
    return jsonResponse(
      {
        ok: false,
        message:
          'No pudimos enviar el correo en este momento. Por favor intenta nuevamente o escríbenos por WhatsApp al +56 9 8369 0847.',
      },
      502
    );
  }
}
