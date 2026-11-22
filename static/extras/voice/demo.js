// What a host page does with the control's event. This one only shows the text; the real app would pass it to its intake form.
const received = document.getElementById('received');

document.addEventListener('voice-transcript', (event) => {
  const { text } = event.detail;
  received.textContent = text;
  received.lang = /\p{Script=Devanagari}/u.test(text) ? 'hi' : 'en'; // so a screen reader picks the right voice
});
