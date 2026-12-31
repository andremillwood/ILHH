import { z } from 'zod';
import { SUPERADMIN_EMAILS } from './admin-accounts.js';

export type NyeActor = {id:string; email?:string|null; email_confirmed_at?:string|null};
export const NYE_STAFF_END = Date.parse('2027-01-01T07:00:00Z'); // event ends 2 a.m. Jamaica
export const NYE_OWNER_EMAIL = 'andremillwood@gmail.com';
const RESERVED_EVENT_STAFF_EMAIL = 'events.adminandmanagement@gmail.com';
const SECOND_RESERVED_EVENT_STAFF_EMAIL = 'tanyathelwell@gmail.com';
// These accounts remain excluded from generic admin even after the event grants expire or are revoked.
export function isReservedNyeStaff(actor:NyeActor|null){ return [RESERVED_EVENT_STAFF_EMAIL,SECOND_RESERVED_EVENT_STAFF_EMAIL].includes(actor?.email?.trim().toLowerCase()||''); }

// Environment variable is optional and closed by default. Set the exact approved staff email only
// after owner authorization. Do not reuse ADMIN_NOTIFY_EMAILS or any mutable membership metadata.
export function configuredNyeStaffEmail(env = process.env.NYE_EVENT_STAFF_EMAIL) {
    const address=env?.trim().toLowerCase();
    return address===RESERVED_EVENT_STAFF_EMAIL ? address : null;
}
export function isConfiguredNyeStaff(actor:NyeActor|null, env = process.env.NYE_EVENT_STAFF_EMAIL, secondEnv = process.env.NYE_EVENT_SECOND_STAFF_EMAIL) {
    const email=actor?.email?.trim().toLowerCase();
    const secondAddress=secondEnv?.trim().toLowerCase();
    return Boolean(email && (email===configuredNyeStaffEmail(env)
        || (process.env.VERCEL_ENV==='production' && secondAddress===SECOND_RESERVED_EVENT_STAFF_EMAIL && email===secondAddress)));
}
export function canManageNye(actor:NyeActor|null, now=Date.now(), env=process.env.NYE_EVENT_STAFF_EMAIL, secondEnv=process.env.NYE_EVENT_SECOND_STAFF_EMAIL) {
    if(!actor?.email_confirmed_at || !z.string().uuid().safeParse(actor.id).success) return false;
    return SUPERADMIN_EMAILS.includes(actor.email?.trim().toLowerCase()||'')
        || (now < NYE_STAFF_END && isConfiguredNyeStaff(actor,env,secondEnv));
}
export function canCorrectNyeContact(actor:NyeActor|null) {
    return Boolean(actor?.email_confirmed_at && z.string().uuid().safeParse(actor.id).success
        && actor.email?.trim().toLowerCase()===NYE_OWNER_EMAIL);
}

// Export is a separate least-privilege entitlement, not general owner administration.
export function canExportNyeRsvp(actor:NyeActor|null,now=Date.now(),env=process.env.NYE_EVENT_STAFF_EMAIL,secondEnv=process.env.NYE_EVENT_SECOND_STAFF_EMAIL) {
    return canCorrectNyeContact(actor)
        || (process.env.VERCEL_ENV==='production' && isReservedNyeStaff(actor) && canManageNye(actor,now,env,secondEnv));
}
