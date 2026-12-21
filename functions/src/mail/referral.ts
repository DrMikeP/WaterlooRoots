/** The one email the site sends today: a founder tagged someone, and the person gets a personal claim link. */
export const SENDER_ADDRESS = 'hello@mail.waterlooroots.ca'
export const REPLY_TO = 'hello@waterlooroots.ca'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
/** A display name safe to put inside a From header. */
export const headerName = (s: string) => s.replace(/[\r\n"<>@,;:\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)

export interface ReferralInput {
  fromName: string
  personName: string
  companyName: string
  link: string
  unsubscribeUrl: string
  postalAddress: string
}

export function renderReferral(i: ReferralInput) {
  const first = i.personName.split(/\s+/)[0] || 'there'
  const subject = `${i.fromName} added you to ${i.companyName} on Waterloo Roots`
  const lines = [
    `Hi ${first},`,
    `${i.fromName} listed you as part of ${i.companyName} on Waterloo Roots, a map of the Waterloo tech community and who came out of where.`,
    `Nothing about you is public until you claim your profile. It takes about two minutes, and you can fix or remove anything.`,
    `Claim your profile: ${i.link}`,
    `You are getting this one email because ${i.fromName} gave us your address. We will not email you again unless you join. If this is not for you, ignore it or unsubscribe: ${i.unsubscribeUrl}`,
    `Waterloo Roots, ${i.postalAddress}. Questions: ${REPLY_TO}`,
  ]
  const html = `<div style="font-family:system-ui,sans-serif;max-width:34rem;margin:auto;line-height:1.5;color:#1d1c19">
<p>Hi ${esc(first)},</p>
<p><b>${esc(i.fromName)}</b> listed you as part of <b>${esc(i.companyName)}</b> on Waterloo Roots, a map of the Waterloo tech community and who came out of where.</p>
<p>Nothing about you is public until you claim your profile. It takes about two minutes, and you can fix or remove anything.</p>
<p><a href="${esc(i.link)}" style="display:inline-block;background:#1d1c19;color:#fff;padding:.7rem 1.2rem;border-radius:999px;text-decoration:none">Claim your profile</a></p>
<p style="color:#6b6a64;font-size:.85rem">You are getting this one email because ${esc(i.fromName)} gave us your address. We will not email you again unless you join. If this is not for you, ignore it or <a href="${esc(i.unsubscribeUrl)}">unsubscribe</a>.<br>Waterloo Roots, ${esc(i.postalAddress)}. Questions: ${esc(REPLY_TO)}</p>
</div>`
  return { subject, text: lines.join('\n\n'), html }
}
