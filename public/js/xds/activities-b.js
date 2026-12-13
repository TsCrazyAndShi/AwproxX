/* Catalog part 2: science, world, computer science and arts. */
const ALL = ['prek', 'k2', '35', '68', '912'];
const A = (id, subject, title, emoji, bands, blurb, mod, extra = {}) => ({ id, subject, title, emoji, bands, blurb, mod, ...extra });

export const OTHER = [
  A('science-quiz', 'science', 'Science Quiz', '🧪', ['k2', '35', '68', '912'], 'Life, earth and physical science for your grade band.', 'quiz', { bank: 'science' }),
  A('states-matter', 'science', 'States of Matter', '💧', ['35', '68'], 'Heat and cool water and watch its particles change.', 'matter'),
  A('solar-system', 'science', 'Solar System Explorer', '🪐', ['k2', '35', '68'], 'Visit the eight planets and compare them.', 'solar'),
  A('periodic-table', 'science', 'Periodic Table Explorer', '⚛️', ['68', '912'], 'Browse all 118 elements, then test yourself.', 'periodic'),
  A('hello-world', 'world', 'Say Hello', '👋', ['prek', 'k2', '35'], 'Learn how to say hello in many languages.', 'hello'),
  A('world-capitals', 'world', 'World Capitals', '🏛️', ['35', '68', '912'], 'Match countries to their capital cities.', 'capitals'),
  A('world-quiz', 'world', 'World & Society Quiz', '🗺️', ['k2', '35', '68', '912'], 'Geography, history and civics for your grade band.', 'quiz', { bank: 'world' }),
  A('code-bee', 'cs', 'Code the Bee', '🐝', ['k2', '35', '68'], 'Write a short program to guide the bee to the flower.', 'code-bee'),
  A('typing-lab', 'cs', 'Typing Lab', '⌨️', ['35', '68', '912'], 'Build typing speed and accuracy with short passages.', 'typing'),
  A('cs-quiz', 'cs', 'Computer Science Quiz', '🖥️', ['35', '68', '912'], 'Algorithms, binary, networks and staying safe online.', 'quiz', { bank: 'cs' }),
  A('music-keys', 'arts', 'Music Keys', '🎹', ALL, 'Play a piano and copy note patterns.', 'music'),
  A('art-pad', 'arts', 'Art Pad', '🖍️', ['prek', 'k2', '35'], 'Draw with colors and brushes, then save your picture.', 'art-pad'),
];
