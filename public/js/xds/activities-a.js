/* Catalog part 1: math and reading. */
const A = (id, subject, title, emoji, bands, blurb, mod, extra = {}) => ({ id, subject, title, emoji, bands, blurb, mod, ...extra });

export const MATH_READING = [
  A('count-it', 'math', 'Count It!', '🍎', ['prek'], 'Count the objects, then tap the right number.', 'count-it'),
  A('shapes-colors', 'math', 'Shapes & Colors', '🔷', ['prek'], 'Spot shapes and name colors.', 'shapes-colors'),
  A('math-facts', 'math', 'Math Facts', '➕', ['k2', '35'], 'Add, subtract, multiply and divide with quick facts.', 'math-facts'),
  A('clock-reader', 'math', 'Clock Reader', '🕒', ['k2', '35'], 'Read the time on an analog clock.', 'clock'),
  A('fraction-lab', 'math', 'Fraction Lab', '🍕', ['35', '68'], 'See fractions as pieces, then name, compare and match them.', 'fractions'),
  A('math-workout', 'math', 'Math Workout', '📐', ['68', '912'], 'Integers, percents, equations, exponents and algebra with worked solutions.', 'math-workout'),
  A('graph-lab', 'math', 'Graph Lab', '📈', ['68', '912'], 'Slide the slope and intercept and watch the line move.', 'graph-lab'),
  A('letters-sounds', 'reading', 'Letters & Sounds', '🔤', ['prek', 'k2'], 'Match letters and find the first sound in a word.', 'letters'),
  A('sight-words', 'reading', 'Sight Words', '👀', ['prek', 'k2'], 'Flashcards for the words you see most often, read aloud.', 'sight-words'),
  A('spelling-bee', 'reading', 'Spelling Bee', '🐝', ['k2', '35', '68'], 'Listen, then spell the word. Hints are one tap away.', 'spelling'),
  A('read-respond', 'reading', 'Read & Respond', '📚', ['k2', '35', '68', '912'], 'Read a short passage, then answer questions about it.', 'reading'),
  A('grammar-quiz', 'reading', 'Grammar & Usage', '✏️', ['35', '68', '912'], 'Pick the correct word or sentence.', 'quiz', { bank: 'grammar' }),
  A('vocab-builder', 'reading', 'Vocabulary Builder', '🧠', ['68', '912'], 'Learn strong words and what they mean.', 'quiz', { bank: 'vocab' }),
];
