import type { SendMail } from "./mail.ts";
import type { Db } from "./sync.ts";
import type { Vault } from "./vault.ts";

export interface ReminderDeps { db: Db; vault: Vault; mail: SendMail; siteUrl: string; now?: () => Date }

/** An email goes out two weeks before a key expires, three days before, and once it has expired. */
const STEPS = [0, 3, 14];
const SERVICES: Record<string, { name: string; page: string; loses: string }> = {
  garmin: { name: "Garmin", page: "https://connect.garmin.com/app/settings/personalApiToken", loses: "le nuove attività non arrivano più sul sito" },
  esri: { name: "Esri", page: "https://location.arcgis.com/", loses: "le mappe tornano alle foto satellitari sfocate" },
};

export const mailOwner = (userId: string) => `${userId}:resend`;
export const emailOf = async (db: Db, userId: string): Promise<string | null> =>
  (await db.query(`select email from neon_auth."user" where id::text = $1`, [userId])).rows[0]?.email ?? null;

export async function sendReminders({ db, vault, mail, siteUrl, now = () => new Date() }: ReminderDeps): Promise<number> {
  const today = now().toISOString().slice(0, 10);
  const { rows } = await db.query(
    `select k.user_id, k.provider, k.expires_on::text as day, k.expires_on - $1::date as days_left, k.reminded, c.secret
     from key_dates k join connections c on c.user_id = k.user_id and c.provider = 'resend'
     where k.expires_on <= $1::date + $2::int`,
    [today, Math.max(...STEPS)],
  );
  let sent = 0;
  for (const row of rows) {
    const step = STEPS.find((days) => row.days_left <= days)!;
    const mark = `${row.day}:${step}`; // a new date starts the reminders again
    if (row.reminded === mark) continue;
    try {
      const key = vault.open(row.secret, mailOwner(row.user_id));
      const to = await emailOf(db, row.user_id);
      const service = SERVICES[row.provider];
      if (!key || !to || !service) continue;
      const day = new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${row.day}T00:00:00Z`));
      const when = row.days_left < 0 ? `è scaduta il ${day}`
        : row.days_left === 0 ? "scade oggi" : row.days_left === 1 ? `scade domani, ${day}` : `scade tra ${row.days_left} giorni, il ${day}`;
      await mail(key, {
        to,
        subject: `La chiave di ${service.name} ${when}`,
        text: `La chiave di ${service.name} ${when}. Senza una chiave valida ${service.loses}.\n\n` +
          `1. Crea una chiave nuova: ${service.page}\n2. Incollala nelle impostazioni del sito, con la nuova scadenza: ${siteUrl}#/impostazioni\n`,
      });
      await db.query("update key_dates set reminded = $3 where user_id = $1 and provider = $2", [row.user_id, row.provider, mark]);
      sent++;
    } catch (error) {
      console.error(error); // not marked as sent, so the next run tries again
    }
  }
  return sent;
}
