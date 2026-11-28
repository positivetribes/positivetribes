// Problem reports from a client's own app (UEP Climb's Help page, R100): "Something isn't working" becomes a
// Problem card in that client's hub, for Positive Tribes to triage. Called only through a service binding to the
// ProblemIntake entrypoint (src/worker.js), so there is no public address and no secret to leak. Which app may file
// to which client's list is fixed here by PROBLEM_INTAKE (client slug = project slug), never by the caller.
// Reports carry the gym, the screen, the reporter's role and their words, never their contact details.
import { InputError, clip, logEvent } from './triage.js';

const field = (value, max, label, required = false) => {
  const text = String(value ?? '').replace(/\r\n/g, '\n').trim();
  if (required && !text) throw new InputError(`${label} is needed.`);
  return text.slice(0, max);
};

// "uep=scheduler,other=app" → { uep: 'scheduler', other: 'app' }
export function intakeTargets(env) {
  return Object.fromEntries(String(env.PROBLEM_INTAKE || '').split(',').map(pair => pair.trim().split('=').map(s => s.trim()))
    .filter(([client, project]) => client && project));
}

export async function reportProblem(env, input) {
  const slug = field(input?.client, 40, 'Client', true);
  const projectSlug = intakeTargets(env)[slug];
  if (!projectSlug) throw new InputError('This app may not file problems for that client.', 403);
  const db = env.DB;
  const target = await db.prepare(
    'SELECT c.id AS client_id, p.id AS project_id, p.name AS project_name FROM clients c JOIN projects p ON p.client_id = c.id WHERE c.slug = ? AND p.slug = ?'
  ).bind(slug, projectSlug).first();
  if (!target) throw new InputError('That client or list is not in the hub.', 404);

  const text = field(input.text, 1800, 'What happened', true);
  const gym = field(input.gym, 120, 'Gym');
  const role = field(input.role, 40, 'Role');
  const screen = field(input.screen, 100, 'Screen');
  const title = clip(`Help page: ${text.replace(/\s+/g, ' ')}`, 120);
  const details = [text, '', [gym && `Gym: ${gym}`, screen && `Screen: ${screen}`, role && `From: ${role}`].filter(Boolean).join(' · '),
    'Sent from the app\'s Help page. UEP staff got a copy by email and reply to the person.'].join('\n');
  // Not Positive Tribes and not a hub user: the card reads as client-raised, so it shows in the command center
  // inbox and as waiting on our reply. The .invalid address can never receive mail.
  const actor = { email: `help-page@${slug}.invalid`, name: `${target.project_name} Help page` };
  const [added] = await db.batch([
    db.prepare(
      `INSERT INTO items (client_id, project_id, kind, title, details, owner, tier, phase, position, added_by)
       VALUES (?, ?, 'problem', ?, ?, '', 'idea', 'full', (SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE client_id = ? AND project_id = ? AND kind = 'problem' AND tier = 'idea'), ?)`
    ).bind(target.client_id, target.project_id, title, details, target.client_id, target.project_id, actor.name),
    logEvent(db, target.client_id, null, 'added', { title, kind: 'problem' }, clip(details), actor)
  ]);
  return { id: added.meta.last_row_id };
}
