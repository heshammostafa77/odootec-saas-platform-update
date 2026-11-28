import nodemailer from 'nodemailer';

const when = value => value ? new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeStyle:'short',timeZone:'UTC'}).format(new Date(value))+' UTC' : 'soon';
const escape = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Every email the Demos portal sends. data holds only what the message needs (no secrets except
// the one-time link token, which is dropped from the job payload once sent).
export function email(kind, data, origin) {
  const link = path => new URL(path, origin).href;
  const content = {
    verify: {
      title:'Confirm your OdooTec Demos account request',
      body:'Use this link within 24 hours to confirm your email with the password you chose. The administrator then reviews your request. If you did not ask for an account, ignore this email: nobody can confirm it without both the link and that password.',
      link:link('/verify-email#'+encodeURIComponent(data.token || '')), action:'Confirm email'
    },
    exists: {
      title:'Someone asked for an OdooTec Demos account with your email',
      body:'Your email already has an account, so nothing was created. If this was you, sign in or reset your password. If not, you can ignore this email.',
      link:link('/forgot-password'), action:'Reset password'
    },
    reset: {
      title:'Reset your OdooTec Demos password',
      body:'Use this link within 30 minutes to choose a new password.',
      link:link('/reset-password#'+encodeURIComponent(data.token || '')), action:'Reset password'
    },
    invite: data.role === 'consultant' ? {
      title:'You are invited to OdooTec Demos',
      body:(data.invitedBy || 'An administrator')+' invited you to create Odoo demos with OdooTec Demos. Use this link within 72 hours to choose your password; your account is approved as soon as you accept. If you did not expect this, ignore this email.',
      link:link('/accept-invitation#'+encodeURIComponent(data.token || '')), action:'Accept invitation'
    } : {
      title:'You are invited to administer OdooTec Demos',
      body:(data.invitedBy || 'An administrator')+' invited you to become an OdooTec Demos administrator. Use this link within 72 hours to choose your password, then set up Google Authenticator for sign-in codes. If you did not expect this, ignore this email.',
      link:link('/accept-invitation#'+encodeURIComponent(data.token || '')), action:'Accept invitation'
    },
    'approval-request': {
      title:'A consultant is waiting for approval',
      body:(data.fullName || 'A consultant')+' ('+data.subjectEmail+') confirmed their email and asked for an OdooTec Demos account.',
      link:link('/admin/consultants'), action:'Review consultants'
    },
    approved: {
      title:'Your OdooTec Demos account is approved',
      body:'You can now sign in and create pre-sales demos.',
      link:link('/sign-in'), action:'Sign in'
    },
    declined: {
      title:'Your OdooTec Demos account request was declined',
      body:'The administrator declined your account request. Contact the OdooTec Demos administrator if you think this is a mistake.',
      link:link('/'), action:'OdooTec Demos'
    },
    'demo-ready': {
      title:'Your demo is ready',
      body:(data.company || 'Your demo')+' is ready at '+data.host+'. It expires on '+when(data.expiresAt)+'. Outgoing email is disabled in the demo.',
      link:link('/'), action:'Open My demos'
    },
    'expiry-warning': {
      title:'Your demo expires on '+when(data.expiresAt),
      body:(data.company || 'Your demo')+' ('+data.host+') stops on '+when(data.expiresAt)+' and is deleted '+(data.graceDays ?? 2)+
        ' days later. Extend it from My demos if you still need it.',
      link:link('/'), action:'Open My demos'
    }
  }[kind];
  if (!content) throw new Error('Unknown email kind.');
  return {
    subject:content.title,
    text:content.title+'\n\n'+content.body+'\n\n'+content.action+' '+content.link,
    html:`<!doctype html><html lang="en"><body style="margin:0;background:#faf8f3;font-family:Arial,sans-serif;color:#2b2729"><table role="presentation" style="margin:32px auto;width:100%;max-width:600px;border:1px solid #ebe7da;border-collapse:collapse;background:white"><tr><td style="background:#9a036c;color:#fff;padding:24px 32px;font-size:20px"><strong>OdooTec</strong> Demos</td></tr><tr><td style="padding:32px"><h1 style="font-family:Georgia,serif;font-size:30px;margin:0 0 20px">${escape(content.title)}</h1><p style="font-size:16px;line-height:1.55;margin:0 0 24px">${escape(content.body)}</p><a href="${escape(content.link)}" style="display:inline-block;padding:13px 20px;background:#9a036c;border-radius:8px;color:#fff;text-decoration:none;font-weight:bold">${escape(content.action)}</a></td></tr></table></body></html>`
  };
}

// name is the EHLO greeting: without it nodemailer sends "[127.0.0.1]" for a pod hostname
// without a dot, which some relays refuse.
export const smtpOptions = env => ({
  url:env.SMTP_URL, name:new URL(env.DEMOS_ORIGIN).hostname,
  requireTLS:env.NODE_ENV==='production', connectionTimeout:10000, socketTimeout:20000
});

export function smtp(env) {
  if (!env.SMTP_URL || !env.DEMOS_MAIL_FROM) return null;
  const transport = nodemailer.createTransport(smtpOptions(env));
  return (to, message, id) => transport.sendMail({
    ...message, from:env.DEMOS_MAIL_FROM, to,
    messageId:'<'+id+'@'+new URL(env.DEMOS_ORIGIN).hostname+'>'
  });
}
