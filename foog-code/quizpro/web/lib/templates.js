// Ready-made quizzes teachers can copy into their account with one click.
const q = (text, options, correctIndex, explanation, timeLimit = 20) => ({ text, options, correctIndex, explanation, timeLimit, points: 1000 });

export const TEMPLATES = [
  {
    key: 'geo',
    icon: '🌍',
    color: 'from-sky-500 to-brand-600',
    title: 'Oʻzbekiston geografiyasi',
    description: 'Oʻzbekiston hududi, daryolari va chegaralari haqida asosiy savollar.',
    language: 'uz',
    difficulty: 'easy',
    questions: [
      q('Oʻzbekiston Respublikasining poytaxti qaysi shahar?', ['Samarqand', 'Toshkent', 'Buxoro', 'Namangan'], 1, 'Toshkent — Oʻzbekistonning poytaxti va eng yirik shahri.'),
      q('Oʻzbekiston tarkibida nechta viloyat bor?', ['10', '12', '13', '14'], 1, '12 ta viloyat, Qoraqalpogʻiston Respublikasi va Toshkent shahri.'),
      q('Oʻzbekiston nechta davlat bilan chegaradosh?', ['3', '4', '5', '6'], 2, 'Qozogʻiston, Qirgʻiziston, Tojikiston, Afgʻoniston va Turkmaniston.'),
      q('Oʻzbekistonning eng baland nuqtasi qaysi?', ['Chimyon choʻqqisi', 'Hazrati Sulton choʻqqisi', 'Zarafshon tizmasi', 'Nurota togʻi'], 1, 'Hazrati Sulton choʻqqisi Hisor tizmasida, taxminan 4643 m.'),
      q('Oʻzbekiston hududidan oqib oʻtuvchi eng uzun daryo qaysi?', ['Sirdaryo', 'Zarafshon', 'Amudaryo', 'Chirchiq'], 2, 'Amudaryo uzunligi taxminan 2540 km.'),
    ],
  },
  {
    key: 'math',
    icon: '🧮',
    color: 'from-amber-500 to-orange-600',
    title: 'Matematika — Tenglamalar',
    description: 'Chiziqli va kvadrat tenglamalarga oid tezkor masalalar.',
    language: 'uz',
    difficulty: 'medium',
    questions: [
      q('2x + 6 = 14 tenglamada x nechaga teng?', ['3', '4', '5', '10'], 1, '2x = 8, demak x = 4.', 30),
      q('3(x − 2) = 9 boʻlsa, x = ?', ['3', '4', '5', '6'], 2, 'x − 2 = 3, demak x = 5.', 30),
      q('x / 4 = 3 tenglamaning yechimi qaysi?', ['7', '12', '0.75', '1'], 1, 'x = 3 · 4 = 12.', 20),
      q('x² = 49 tenglamaning musbat ildizi?', ['6', '7', '8', '24.5'], 1, '7 · 7 = 49.', 20),
      q('ax² + bx + c = 0 tenglamaning diskriminanti qanday hisoblanadi?', ['b² − 4ac', 'b² + 4ac', '4ac − b²', 'a² − 4bc'], 0, 'D = b² − 4ac.', 20),
    ],
  },
  {
    key: 'bio',
    icon: '🧬',
    color: 'from-green-500 to-emerald-700',
    title: 'Biologiya — Hujayra va genetika',
    description: 'Hujayra tuzilishi, DNK va inson organizmi haqida.',
    language: 'uz',
    difficulty: 'medium',
    questions: [
      q('Fotosintez oʻsimlik hujayrasining qaysi organoidida boradi?', ['Mitoxondriya', 'Xloroplast', 'Ribosoma', 'Yadro'], 1, 'Xloroplastlardagi xlorofill yorugʻlik energiyasini yutadi.'),
      q('DNK qisqartmasining toʻliq nomi?', ['Dezoksiribonuklein kislota', 'Ribonuklein kislota', 'Dinamik nuklein kislota', 'Dezoksiriboza nitrat'], 0, 'DNK — dezoksiribonuklein kislota.'),
      q('Odamning somatik hujayrasida nechta xromosoma bor?', ['23', '44', '46', '48'], 2, '23 juft, ya’ni 46 ta xromosoma.'),
      q('Qonda kislorodni qaysi hujayralar tashiydi?', ['Leykotsitlar', 'Trombotsitlar', 'Eritrotsitlar', 'Limfotsitlar'], 2, 'Eritrotsitlardagi gemoglobin kislorodni biriktiradi.'),
      q('Inson tanasidagi eng katta organ qaysi?', ['Jigar', 'Oʻpka', 'Teri', 'Miya'], 2, 'Teri — maydoni va massasi boʻyicha eng katta organ.'),
    ],
  },
  {
    key: 'en',
    icon: '🇬🇧',
    color: 'from-violet-500 to-fuchsia-600',
    title: 'English — Basic Grammar',
    description: 'Quick check of everyday English grammar.',
    language: 'en',
    difficulty: 'easy',
    questions: [
      q('She ___ to school every day.', ['go', 'goes', 'going', 'gone'], 1, 'Third person singular in Present Simple takes -s/-es.'),
      q('What is the past tense of “buy”?', ['buyed', 'bought', 'brought', 'buys'], 1, '“Buy” is irregular: buy – bought – bought.'),
      q('Choose the correct article: ___ apple a day.', ['A', 'An', 'The', '—'], 1, '“An” is used before vowel sounds.'),
      q('They ___ watching TV when I called.', ['was', 'were', 'are', 'is'], 1, 'Past Continuous with “they” uses “were”.'),
      q('Which word is an adverb?', ['quick', 'quickly', 'quickness', 'quicker'], 1, 'Adverbs often end in -ly and describe verbs.'),
    ],
  },
];
