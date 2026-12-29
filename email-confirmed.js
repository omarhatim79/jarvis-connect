'use strict';
// Do not retain authentication fragments, send them anywhere, or log them.
const fragment = new URLSearchParams(window.location.hash.slice(1));
const query = new URLSearchParams(window.location.search);
const failed = fragment.has('error') || fragment.has('error_code') || query.has('error') || query.has('error_code');
window.history.replaceState(null, '', window.location.pathname);
if (failed) {
    document.getElementById('message').textContent = 'This confirmation link could not be completed. Return to Jarvis and request a new confirmation email.';
    document.getElementById('message-ar').textContent = 'تعذّر إكمال رابط التأكيد. عُد إلى جارفيس واطلب رسالة تأكيد جديدة.';
}
