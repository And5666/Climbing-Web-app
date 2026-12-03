/* Community chat: send one message, then quietly poll for the next.
 * The page is complete without this file; the form posts to chat-send. */
(function () {
    'use strict';

    const log = document.getElementById('chat-log');
    if (!log) return;

    const form = document.getElementById('chat-form');
    const input = document.getElementById('chat-input');
    const send = document.getElementById('chat-send');
    const error = document.getElementById('chat-error');
    const pollUrl = log.dataset.pollUrl || '';
    const currentUser = log.dataset.currentUser || '';
    let lastId = Number(log.dataset.lastId) || 0;
    let polling = false;

    function nearBottom() {
        return log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    }

    function scrollToBottom(force) {
        if (force || nearBottom()) log.scrollTop = log.scrollHeight;
    }

    function text(tag, className, value) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        el.textContent = value ?? '';
        return el;
    }

    function messageElement(m) {
        const article = document.createElement('article');
        article.className = 'chat-msg' +
            (m.is_mine ? ' is-mine' : '') + (m.staff ? ' is-staff' : '');
        article.id = 'message-' + m.id;
        article.dataset.messageId = m.id;

        if (m.avatar) {
            const img = document.createElement('img');
            img.src = m.avatar;
            img.alt = '';
            img.className = 'chat-avatar';
            article.append(img);
        } else {
            const avatar = text('span', 'chat-avatar avatar-fallback', m.initial);
            avatar.setAttribute('aria-hidden', 'true');
            article.append(avatar);
        }

        const main = document.createElement('div');
        main.className = 'chat-msg-main';
        const head = document.createElement('header');
        head.className = 'chat-msg-head';
        if (m.author) {
            const author = text('button', 'chat-author', m.author_name);
            author.type = 'button';
            author.dataset.username = m.author;
            head.append(author);
        } else {
            head.append(text('span', 'chat-author', m.author_name));
        }
        if (m.staff) head.append(text('span', 'chat-staff', 'Admin'));
        const time = text('time', '', m.ago);
        time.dateTime = m.created_at;
        time.title = m.created_at;
        head.append(time);
        main.append(head);

        if (m.title) main.append(text('p', 'chat-subject', m.title));
        main.append(text('div', 'chat-text', m.body));
        if (m.comments) {
            const link = text('a', 'chat-thread',
                m.comments + (m.comments === 1 ? ' reply' : ' replies'));
            link.href = m.thread_url;
            main.append(link);
        }
        article.append(main);
        // Own messages align right in CSS; compare here too so a message
        // sent on another tab looks right when the poll brings it in.
        if (!m.is_mine && currentUser && m.author === currentUser) {
            article.classList.add('is-mine');
        }
        return article;
    }

    function appendMessages(messages, force) {
        if (!messages || !messages.length) return;
        const wasNearBottom = nearBottom();
        const empty = log.querySelector('.chat-empty');
        if (empty) empty.remove();
        messages.forEach(function (m) {
            if (document.getElementById('message-' + m.id)) return;
            log.append(messageElement(m));
            lastId = Math.max(lastId, Number(m.id) || 0);
        });
        log.dataset.lastId = String(lastId);
        if (force || wasNearBottom) scrollToBottom(true);
    }

    async function poll(force) {
        if (polling || !pollUrl || document.hidden) return;
        polling = true;
        try {
            const res = await fetch(pollUrl + '?after=' + encodeURIComponent(lastId), {
                headers: {'Accept': 'application/json'},
                credentials: 'same-origin',
            });
            if (!res.ok) return;
            const data = await res.json();
            appendMessages(data.messages, force);
        } catch (e) {
            /* offline: the next poll will try again */
        } finally {
            polling = false;
        }
    }

    if (form && input && send) {
        const showError = function (message) {
            if (!error) return;
            error.textContent = message;
            error.hidden = !message;
        };
        const grow = function () {
            input.style.height = 'auto';
            input.style.height = Math.min(120, input.scrollHeight) + 'px';
        };
        input.addEventListener('input', grow);
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                form.requestSubmit();
            }
        });
        form.addEventListener('submit', async function (e) {
            e.preventDefault();
            const body = input.value.trim();
            if (!body) return;
            showError('');
            send.disabled = true;
            try {
                const createUrl = form.dataset.createUrl;
                await window.forumApi(createUrl, 'POST', {title: '', body: body});
                input.value = '';
                grow();
                await poll(true);
            } catch (err) {
                showError(err.message || 'Could not send that message.');
            } finally {
                send.disabled = false;
                input.focus();
            }
        });
    }

    // Start at the newest message, then poll while the tab is visible.
    scrollToBottom(true);
    setInterval(function () { poll(false); }, 12000);
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) poll(false);
    });
})();
