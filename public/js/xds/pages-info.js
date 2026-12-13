/* Teachers & families, About, Privacy and Accessibility. */
import { h } from '../core/dom.js';
import { pageHead } from './pages-browse.js';
import { ACTIVITIES } from './catalog.js';
import { store } from './store.js';
import { openAccessibility } from './layout.js';

const page = (title, lead, crumb, ...body) => ({ title, el: h('div', { class: 'page prose' }, pageHead(title, lead, [['Home', '#/'], [crumb || title]]), ...body) });
const list = (items) => h('ul', {}, items.map((t) => h('li', {}, t)));

export const teachersPage = () => page('Teachers & families', 'Ways to use XDS Global alongside what is happening in class or at home.', null,
  h('h2', {}, 'Getting started'),
  list(['Pick a grade band, then choose an activity. Each round is ten questions and takes a few minutes.', 'Share a direct link. Every activity has its own address, for example #/play/math-facts?band=35, so students can bookmark it.', 'Stars are earned per round: one star for 60%, two for 80% and three for 95% or better.']),
  h('h2', {}, 'Ideas for the classroom'),
  list(['Warm-ups: start a lesson with one round of Math Facts or Spelling Bee.', 'Stations: let one group practice on devices while another works with you.', 'Review: use the quizzes before a unit test to find topics that need another look.', 'Home practice: families can use the same links on a phone or tablet.']),
  h('h2', {}, 'What to know'),
  list(['XDS Global is a practice site, not a full curriculum, and it is not aligned to a specific standards document.', 'Nothing is reported back to you. Progress is saved only on the student\'s own device, so it cannot be used as a gradebook.', 'There are no accounts, ads or purchases.', `There are ${ACTIVITIES.length} activities across Pre-K to Grade 12.`]));

export const aboutPage = () => page('About XDS Global', 'A free practice site for learners from Pre-K through Grade 12.', 'About',
  h('p', {}, 'XDS Global brings short, focused practice activities together in one place: math, reading and writing, science, world and society, computer science, and arts and music.'),
  h('p', {}, 'Activities are grouped into five grade bands so a young learner and a high school student each see work that fits. Everything runs in your browser, so it is quick to open and does not need an account.'),
  h('h2', {}, 'What we believe'),
  list(['Practice should be short, clear and kind. Wrong answers get an explanation, not a buzzer.', 'Learners should not have to hand over personal information to practice.', 'Everyone should be able to use the site, so accessibility settings are built in.']),
  h('p', { class: 'muted' }, 'Questions are written for this site and are meant for practice. If you spot a mistake in an answer, please tell your teacher or the person who shared the site with you.'));

export const privacyPage = () => page('Privacy', 'What this site remembers, and what it does not.', null,
  h('h2', {}, 'What is saved on your device'),
  list(['Your first name and grade band, if you choose to enter them.', 'Your stars and best scores for each activity.', 'Your accessibility choices (text size, contrast, calm mode, read-aloud).']),
  h('p', {}, 'These are stored in your browser\'s local storage on your own device. Nothing in this list is sent to a server or to anyone else. Clearing your browser data, or using the "Clear my name and stars" button, removes it.'),
  h('h2', {}, 'What we do not do'),
  list(['No accounts, passwords or sign-in.', 'No advertising and no tracking of what you do.', 'No microphone or camera. The read-aloud feature uses the voices already on your device.']),
  h('h2', {}, 'Good to know'),
  h('p', {}, 'Like any website, the server that delivers these pages can keep ordinary technical logs, such as the time of a request. That depends on who runs the server.'),
  h('p', { class: 'muted' }, `Right now this device has saved ${Object.keys(store.progress).length} activity score${Object.keys(store.progress).length === 1 ? '' : 's'}${store.learner.name ? ' and a first name' : ''}.`));

export const accessibilityPage = () => page('Accessibility', 'Tools built in for every learner.', null,
  h('h2', {}, 'Settings you can change'),
  list(['Text size: normal, large or extra large.', 'Wider spacing between letters, words and lines.', 'High contrast with stronger outlines.', 'Calm mode, which turns off movement and animation. The site also respects the "reduce motion" setting of your device.', 'Read aloud, which uses your device\'s voices when your browser provides them.']),
  h('button', { class: 'btn btn-primary', type: 'button', onclick: openAccessibility }, 'Open accessibility settings'),
  h('h2', {}, 'Using a keyboard'),
  list(['Everything can be reached with Tab and activated with Enter or Space.', 'In multiple-choice questions, press the number keys 1 to 4 to choose an answer.', 'Press Esc to close any pop-up window.']),
  h('h2', {}, 'Known limits'),
  list(['Art Pad needs a mouse, finger or stylus to draw.', 'Read aloud quality depends on the voices installed on your device, and some devices have none.', 'We are still improving. If something is hard to use, tell your teacher or the person who shared the site.']));
