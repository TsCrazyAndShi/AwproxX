/* What XDS Global offers: grade bands and subjects. */
export const BANDS = [
  { id: 'prek', label: 'Pre-K', grades: 'Pre-K', ages: 'Ages 3 to 5', blurb: 'Play-based first steps: counting, shapes, colors, letters and music.' },
  { id: 'k2', label: 'K-2', grades: 'Grades K-2', ages: 'Ages 5 to 8', blurb: 'Early reading, number sense, telling time and first coding puzzles.' },
  { id: '35', label: '3-5', grades: 'Grades 3-5', ages: 'Ages 8 to 11', blurb: 'Times tables, fractions, spelling, typing and the wider world.' },
  { id: '68', label: '6-8', grades: 'Grades 6-8', ages: 'Ages 11 to 14', blurb: 'Ratios, equations, graphs, the periodic table and vocabulary.' },
  { id: '912', label: '9-12', grades: 'Grades 9-12', ages: 'Ages 14 to 18', blurb: 'Algebra and beyond, exam-style vocabulary, science and civics.' },
];

export const SUBJECTS = [
  { id: 'math', label: 'Math', emoji: '🧮', blurb: 'Counting, facts, fractions, equations and graphs.' },
  { id: 'reading', label: 'Reading & Writing', emoji: '📖', blurb: 'Letters, sight words, spelling, grammar and vocabulary.' },
  { id: 'science', label: 'Science', emoji: '🔬', blurb: 'Matter, the solar system, the periodic table and more.' },
  { id: 'world', label: 'World & Society', emoji: '🌍', blurb: 'Languages, capitals, geography, history and civics.' },
  { id: 'cs', label: 'Computer Science', emoji: '💻', blurb: 'Coding puzzles, typing and how computers work.' },
  { id: 'arts', label: 'Arts & Music', emoji: '🎨', blurb: 'Draw, play notes and make patterns.' },
];

export const bandById = (id) => BANDS.find((b) => b.id === id) || null;
export const subjectById = (id) => SUBJECTS.find((s) => s.id === id) || null;
