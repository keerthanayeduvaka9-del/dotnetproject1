(() => {
  'use strict';

  const stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = 'customer-assistant.css';
  document.head.appendChild(stylesheet);

  const root = document.createElement('div');
  root.className = 'keekos-help';
  root.innerHTML = `
    <button class="keekos-help-toggle" type="button" aria-controls="keekos-help-panel" aria-expanded="false">
      <span class="keekos-help-spark" aria-hidden="true">✦</span><span>Ask Keekos</span>
    </button>
    <section class="keekos-help-panel" id="keekos-help-panel" aria-labelledby="keekos-help-title" hidden>
      <header class="keekos-help-head">
        <div class="keekos-help-avatar" aria-hidden="true">✦</div>
        <div class="keekos-help-heading"><h2 id="keekos-help-title">Ask Keekos</h2><p>Your restaurant guide</p></div>
        <button class="keekos-help-close" type="button" aria-label="Close customer assistant">×</button>
      </header>
      <p class="keekos-help-intro">Ask about the menu, ordering or using this app. Responses are AI-generated, so please check important details with the restaurant.</p>
      <div class="keekos-help-messages" role="log" aria-live="polite" aria-relevant="additions text" aria-label="Customer assistant conversation"></div>
      <p class="keekos-help-notice">Your question is sent to Groq to generate a reply. Voice input may send audio to your browser's speech provider. Please don't share personal information, passwords or payment details.</p>
      <form class="keekos-help-form">
        <label class="keekos-help-label" for="keekos-help-input">Your question</label>
        <div class="keekos-help-entry"><input id="keekos-help-input" name="question" type="text" maxlength="1000" autocomplete="off" placeholder="How can I place an order?" required><button class="keekos-help-mic" type="button" aria-label="Start voice input" aria-pressed="false" title="Start voice input">🎙</button><button class="keekos-help-send" type="submit" aria-label="Send question">Send</button></div>
        <p class="keekos-help-status" role="status" aria-live="polite"></p>
      </form>
    </section>`;
  document.body.appendChild(root);

  const toggle = root.querySelector('.keekos-help-toggle');
  const panel = root.querySelector('.keekos-help-panel');
  const close = root.querySelector('.keekos-help-close');
  const form = root.querySelector('form');
  const input = root.querySelector('input');
  const send = form.querySelector('.keekos-help-send');
  const mic = form.querySelector('.keekos-help-mic');
  const messages = root.querySelector('.keekos-help-messages');
  const status = root.querySelector('.keekos-help-status');
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  let listening = false;

  function setListening(active) {
    listening = active;
    mic.setAttribute('aria-pressed', String(active));
    mic.setAttribute('aria-label', active ? 'Stop voice input' : 'Start voice input');
    mic.title = active ? 'Stop voice input' : 'Start voice input';
  }

  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => { setListening(true); status.textContent = 'Listening… Speak your question.'; };
    recognition.onresult = event => {
      const spoken = Array.from(event.results).map(result => result[0].transcript).join(' ').trim();
      if (spoken) {
        input.value = [input.value.trim(), spoken].filter(Boolean).join(' ').slice(0, input.maxLength);
        status.textContent = 'Voice captured. Review your question and press Send.';
      }
    };
    recognition.onerror = event => {
      setListening(false);
      status.textContent = event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Microphone access was denied. Allow it in your browser or type your question.'
        : event.error === 'no-speech'
          ? 'No speech was heard. Try again or type your question.'
          : 'Voice input is unavailable. Check your microphone and connection, or type your question.';
    };
    recognition.onend = () => {
      setListening(false);
      if (status.textContent.startsWith('Listening')) status.textContent = 'Voice input stopped. You can type or try again.';
    };
  }
  mic.addEventListener('click', () => {
    if (!recognition) { status.textContent = 'Voice input is not supported in this browser. Please type your question.'; return; }
    if (listening) { recognition.stop(); return; }
    try { recognition.start(); }
    catch { status.textContent = 'Voice input could not start. Please try again or type your question.'; }
  });

  function addMessage(role, text) {
    const bubble = document.createElement('p');
    bubble.className = `keekos-help-bubble keekos-help-bubble--${role}`;
    bubble.textContent = text;
    messages.appendChild(bubble);
    messages.scrollTop = messages.scrollHeight;
  }

  addMessage('assistant', 'Hello! What would you like to know about Keekos?');
  function setOpen(open) {
    if (!open && listening && recognition) recognition.stop();
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) input.focus();
    else toggle.focus();
  }
  toggle.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => setOpen(false));
  panel.addEventListener('keydown', event => { if (event.key === 'Escape') setOpen(false); });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || send.disabled) return;
    if (listening && recognition) recognition.stop();
    if (window.location.protocol === 'file:') {
      status.textContent = 'Open the restaurant website through its running server, not a file on your computer, to use the assistant.';
      return;
    }
    addMessage('customer', message);
    input.value = '';
    send.disabled = true;
    mic.disabled = true;
    input.disabled = true;
    status.textContent = 'Thinking…';
    try {
      const csrfResponse = await fetch('/api/auth/csrf', { credentials: 'same-origin', headers: { 'Accept': 'application/json' } });
      if (!csrfResponse.ok) throw new Error('Could not prepare a secure request. Refresh the page and try again.');
      const csrf = await csrfResponse.json();
      if (!csrf.token) throw new Error('Could not prepare a secure request. Refresh the page and try again.');
      const response = await fetch('/api/customer-assistant', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-CSRF-TOKEN': csrf.token },
        body: JSON.stringify({ message })
      });
      if (response.status === 401) throw new Error('Please sign in to your restaurant account to use the assistant.');
      if (response.status === 403) throw new Error('This request was not allowed. Please refresh the page and sign in again.');
      if (response.status === 429) throw new Error('Too many questions right now. Please wait a moment and try again.');
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.answer !== 'string' || !data.answer.trim()) {
        throw new Error(typeof data.message === 'string' ? data.message : 'The assistant is unavailable right now. Please try again later.');
      }
      addMessage('assistant', data.answer);
      status.textContent = '';
    } catch (error) {
      addMessage('assistant', error.message || 'The assistant is unavailable right now. Please try again later.');
      status.textContent = '';
    } finally {
      input.disabled = false;
      send.disabled = false;
      mic.disabled = false;
      if (!panel.hidden) input.focus();
    }
  });
})();
