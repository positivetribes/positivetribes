// Shared behavior for the main site pages: the small-screen Menu, and the contact form on /contact.html.
document.documentElement.classList.add('js');

// Menu: below 900px (see site.css) the nav links fold behind this button; Contact stays visible.
(() => {
  const header = document.querySelector('header');
  const nav = header?.querySelector('.nav');
  if (!nav) return;
  if (!nav.id) nav.id = 'site-nav';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'menu-toggle';
  button.setAttribute('aria-controls', nav.id);
  button.setAttribute('aria-expanded', 'false');
  button.textContent = 'Menu';
  nav.append(button);
  const set = (open) => {
    header.classList.toggle('menu-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Close' : 'Menu';
  };
  button.addEventListener('click', () => set(!header.classList.contains('menu-open')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && header.classList.contains('menu-open')) { set(false); button.focus(); } });
  matchMedia('(min-width: 900px)').addEventListener('change', (e) => { if (e.matches) set(false); });
})();

// Contact page form: same fields, API (/api/contact) and analytics event as the home page dialog.
(() => {
  const form = document.querySelector('#contact-page-form');
  if (!form) return;
  const fields = form.querySelector('fieldset');
  const status = form.querySelector('.contact-status');
  const label = form.querySelector('.send-label');
  const sent = document.querySelector('#contact-sent-panel');
  const select = form.querySelector('#contact-reason');
  const wanted = new URLSearchParams(location.search).get('reason');
  if (wanted && [...select.options].some((o) => o.value === wanted)) select.value = wanted;
  const next = {
    general: 'We’ll read your message and reply by email soon.',
    project: 'We’ll be in touch soon to set up a conversation about your project.',
    care: 'We’ll be in touch soon to talk through the plan that fits.',
    pulselift: 'We’ll email you a TestFlight invite soon so you can start testing PulseLift.',
    volunteer: 'We’ll reach out soon about ways to get involved.',
    climbpartners: 'We’ll email you a personal invite link to join Climb Partners soon.'
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (fields.disabled) return;
    const data = Object.fromEntries(new FormData(form));
    status.textContent = '';
    status.dataset.error = 'false';
    fields.disabled = true;
    label.textContent = 'Sending…';
    try {
      const response = await fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || 'We could not confirm your message was sent. Please try again or email us directly.');
      window.gtag?.('event', 'generate_lead', { form_id: 'contact-page-form' });
      const first = String(data.name || '').trim().split(/\s+/)[0];
      sent.querySelector('.sent-thanks').textContent = first ? `Thanks, ${first}.` : 'Thank you.';
      sent.querySelector('.sent-next').textContent = next[data.reason] || next.general;
      form.reset();
      form.hidden = true;
      sent.hidden = false;
      sent.querySelector('h2').focus();
    } catch (error) {
      status.dataset.error = 'true';
      status.textContent = error.message === 'Failed to fetch' ? 'We could not confirm your message was sent. Please check your connection or email us directly.' : error.message;
    } finally {
      fields.disabled = false;
      label.textContent = 'Send message';
    }
  });
})();
