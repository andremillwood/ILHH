import { z } from 'zod';
import { SUPERADMIN_EMAILS } from './admin-accounts.js';

export type NyeActor = {id:string; email?:string|null; email_confirmed_at?:string|null};
export const NYE_STAFF_END = Date.parse('2027-01-01T07:00:00Z'); // event ends 2 a.m. Jamaica
export const NYE_OWNER_EMAIL = 'andremillwood@gmail.com';
const RESERVED_EVENT_STAFF_EMAIL = 'events.adminandmanagement@gmail.com';
// This account must remain excluded from generic admin even after the event grant is revoked.
export function isReservedNyeStaff(actor:NyeActor|null){ return actor?.email?.trim().toLowerCase()===RESERVED_EVENT_STAFF_EMAIL; }

// Environment variable is optional and closed by default. Set the exact approved staff email only
// after owner authorization. Do not reuse ADMIN_NOTIFY_EMAILS or any mutable membership metadata.
export function configuredNyeStaffEmail(env = process.env.NYE_EVENT_STAFF_EMAIL) {
    const address=env?.trim().toLowerCase();
    return address===RESERVED_EVENT_STAFF_EMAIL ? address : null;
}
export function isConfiguredNyeStaff(actor:NyeActor|null, env = process.env.NYE_EVENT_STAFF_EMAIL) {
    const email=configuredNyeStaffEmail(env);
    return Boolean(email && actor?.email?.trim().toLowerCase()===email);
}
export function canManageNye(actor:NyeActor|null, now=Date.now(), env=process.env.NYE_EVENT_STAFF_EMAIL) {
    if(!actor?.email_confirmed_at || !z.string().uuid().safeParse(actor.id).success) return false;
    return SUPERADMIN_EMAILS.includes(actor.email?.trim().toLowerCase()||'')
        || (now < NYE_STAFF_END && isConfiguredNyeStaff(actor,env));
}
export function canCorrectNyeContact(actor:NyeActor|null) {
    return Boolean(actor?.email_confirmed_at && z.string().uuid().safeParse(actor.id).success
        && actor.email?.trim().toLowerCase()===NYE_OWNER_EMAIL);
}
