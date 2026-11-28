import nodemailer from 'nodemailer';
const names = { construction:'Odoo Construction', property:'Odoo Property Management', fund:'Odoo Fund Management' };
const when = value => value ? new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeStyle:'short',timeZone:'UTC'}).format(new Date(value))+' UTC' : 'the deadline';
const plural = (count,word) => count+' '+word+(count===1?'':'s');
const escape = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function email(kind, data, origin) {
  const dashboard = new URL('/account', origin).href;
  const access = data.accessToken && new URL('/account?subscription='+data.id+'#access='+data.accessToken,origin).href;
  const content = {
    received: {
      title:'We received your request',
      body:'Your '+names[data.solution]+' subscription is awaiting review.',
      link:dashboard, action:'View request'
    },
    ready: {
      title:'Your Odoo instance is ready',
      body:data.company+' is ready to use.'+(access?' Sign in to the customer portal to view your Odoo login. The access link is valid for 24 hours.':''),
      link:access || data.instance_url, action:access?'Get Odoo access':'Open Odoo', secondary:dashboard
    },
    verify: {
      title:'Confirm your OdooTec Store account',
      body:'Use this link within 24 hours to finish creating your account with the password you chose. If you did not sign up, ignore this email: nobody can finish the account without both the link and that password.',
      link:new URL('/verify-email#'+encodeURIComponent(data.token || ''),origin).href, action:'Confirm email'
    },
    exists: {
      title:'Someone tried to create an OdooTec Store account with your email',
      body:'Your email already has an account, so nothing was created. If this was you, sign in or reset your password. If not, you can ignore this email.',
      link:new URL('/forgot-password',origin).href, action:'Reset password', secondary:new URL('/sign-in',origin).href, secondaryLabel:'Sign in'
    },
    invite: {
      title:'You are invited to administer the OdooTec Store',
      body:(data.invitedBy || 'An administrator')+' invited you to become an OdooTec Store administrator. Use this link within 72 hours to choose your password, then set up an authenticator app for sign-in codes. If you did not expect this, ignore this email.',
      link:new URL('/accept-invitation#'+encodeURIComponent(data.token || ''),origin).href, action:'Accept invitation'
    },
    'admin-alert': data.action === 'provisioning' ? {
      title:'Provisioning needs attention: '+(data.company || 'a subscription'),
      body:'Provisioning for '+(data.company || 'a subscription')+' stopped'+(data.reason ? ': '+data.reason : '.')+
        ' The customer still sees that their instance is being prepared. Open the request to see the failed step and retry it.',
      link:new URL('/admin',origin).href, action:'Open requests'
    } : data.action === 'removed' ? {
      title:'OdooTec Store administrator removed',
      body:(data.actorEmail || 'An administrator')+' removed administrator access for '+data.subjectEmail+'. If this was not expected, review the Store administrators now.',
      link:new URL('/admin/administrators',origin).href, action:'Review administrators'
    } : {
      title:'A new OdooTec Store administrator joined',
      body:data.subjectEmail+' accepted an administrator invitation from '+(data.actorEmail || 'an administrator')+' and now has full administrator access. If this was not expected, review the Store administrators now.',
      link:new URL('/admin/administrators',origin).href, action:'Review administrators'
    },
    'licence-warning': {
      title:'Your Odoo subscription has more users than it includes',
      body:(data.company || 'Your company')+' has '+plural(data.activeUsers,'active Odoo user')+', but the '+(names[data.solution] || 'Odoo')+' subscription includes '+plural(data.seats,'user')+
        '. Deactivate '+plural(Math.max(1,data.activeUsers-data.seats),'user')+' in Odoo or ask us to add users before '+when(data.deadline)+
        '. If the subscription still has more active users than it includes then, Odoo access will be suspended. Your data is kept.',
      link:dashboard, action:'View subscription'
    },
    'licence-expiry': {
      title:'Your Odoo subscription expires in '+plural(data.days,'day'),
      body:'The '+(names[data.solution] || 'Odoo')+' subscription for '+(data.company || 'your company')+' ends on '+when(data.expiresAt)+
        '. Renew it before then to keep using Odoo without interruption. If it is not renewed, Odoo access stops when it expires'+
        (data.deadline && data.deadline!==data.expiresAt ? ' and the subscription is suspended on '+when(data.deadline) : '')+'. Your data is kept.',
      link:dashboard, action:'View subscription'
    },
    'licence-suspended': {
      title:'Your Odoo subscription is suspended',
      body:(data.reason==='seats'
        ? (data.company || 'Your company')+' still had '+plural(data.activeUsers,'active Odoo user')+' for '+plural(data.seats,'included user')+' after '+when(data.deadline)
        : 'The '+(names[data.solution] || 'Odoo')+' subscription for '+(data.company || 'your company')+' expired on '+when(data.expiresAt)+' and was not renewed')+
        ', so Odoo access is suspended. Your data and backups are kept. Contact us to restore access.',
      link:dashboard, action:'View subscription'
    },
    'odoo-access': {
      title:'Your Odoo password was reset',
      body:'An administrator reset the Odoo password for '+(data.company || 'your company')+'. Your previous Odoo password no longer works.'+
        (access?' Sign in to the customer portal to view your new Odoo password. The link is valid for 24 hours.':' Contact us for a new access link.'),
      link:access || dashboard, action:access?'Get new Odoo password':'View subscription', secondary:dashboard
    },
    reset: {
      title:'Reset your OdooTec Store password',
      body:'Use this link within 30 minutes to choose a new password.',
      link:new URL('/reset-password#'+encodeURIComponent(data.token || ''),origin).href, action:'Reset password'
    }
  }[kind];
  return {
    subject:content.title,
    text:content.title+'\n\n'+content.body+'\n\n'+content.action+' '+content.link+(content.secondary?'\n'+(content.secondaryLabel||'View instance details')+' '+content.secondary:''),
    html:`<!doctype html><html lang="en"><body style="margin:0;background:#f6f4ee;font-family:Arial,sans-serif;color:#101b2c"><table role="presentation" style="margin:32px auto;width:100%;max-width:600px;border:1px solid #d8ddd8;border-collapse:collapse;background:white"><tr><td style="background:#101b2c;color:#fff;padding:24px 32px;font-size:20px"><strong>OdooTec</strong> Store</td></tr><tr><td style="padding:32px"><h1 style="font-family:Georgia,serif;font-size:32px;margin:0 0 20px">${escape(content.title)}</h1><p style="font-size:16px;line-height:1.55;margin:0 0 24px">${escape(content.body)}</p><a href="${escape(content.link)}" style="display:inline-block;padding:13px 20px;background:#17685e;border-radius:6px;color:#fff;text-decoration:none;font-weight:bold">${escape(content.action)}</a>${content.secondary?`<p><a style="color:#17685e" href="${escape(content.secondary)}">${escape(content.secondaryLabel||'View instance details')}</a></p>`:''}</td></tr></table></body></html>`
  };
}

// Connection options go in the first argument; createTransport's second argument holds message
// defaults only. name is the EHLO greeting: without it nodemailer sends "[127.0.0.1]" for a pod
// hostname without a dot, which Google's SMTP relay refuses with "421 4.7.0 Try again later".
export const smtpOptions = env => ({
  url:env.SMTP_URL, name:new URL(env.STORE_ORIGIN).hostname,
  requireTLS:env.NODE_ENV==='production', connectionTimeout:10000, socketTimeout:20000
});

export function smtp(env) {
  if (!env.SMTP_URL || !env.STORE_MAIL_FROM) return null;
  const transport = nodemailer.createTransport(smtpOptions(env));
  return (to, message, id) => transport.sendMail({
    ...message, from:env.STORE_MAIL_FROM, to,
    messageId:'<'+id+'@'+new URL(env.STORE_ORIGIN).hostname+'>'
  });
}
