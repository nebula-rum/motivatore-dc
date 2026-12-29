export class MailError extends Error {
  readonly status: number;
  constructor(status: number, detail: string) {
    super(`Resend ha risposto ${status}: ${detail}`);
    this.status = status;
  }
}
export interface Message { to: string; subject: string; text: string }
export type SendMail = (key: string, message: Message) => Promise<void>;

/** Without a domain of its own, Resend's test sender reaches only the address the Resend account was made with. */
const FROM = "Allenamento <onboarding@resend.dev>";

export const createMail = (fetchImpl: typeof fetch = fetch): SendMail => async (key, message) => {
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "user-agent": "allenamento/1.0" },
    body: JSON.stringify({ from: FROM, to: [message.to], subject: message.subject, text: message.text }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new MailError(response.status, (await response.text()).slice(0, 300));
};
