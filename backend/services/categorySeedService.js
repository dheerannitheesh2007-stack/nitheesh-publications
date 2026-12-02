import slugify from 'slugify';
import { generateUuid, query } from '../config/db.js';

const DEFAULT_CATEGORIES = [
  {
    name: 'Personal Development',
    description: 'Books on mindset, habits, leadership, and personal growth.',
  },
  {
    name: 'Education',
    description: 'Academic resources, study guides, and learning materials.',
  },
  {
    name: 'Agriculture',
    description: 'Sustainable farming, crop science, and rural innovation.',
  },
  {
    name: 'Technology',
    description: 'Computing, engineering, digital literacy, and emerging tech.',
  },
  {
    name: 'Social Awareness',
    description: 'Civic responsibility, community welfare, and social thought.',
  },
  {
    name: 'Women Empowerment',
    description: 'Stories, leadership, rights, and voices of resilience.',
  },
  {
    name: 'General Knowledge',
    description: 'Reference works, current affairs, and broad knowledge.',
  },
  {
    name: 'Tamil Literature',
    description: 'Classical and modern Tamil poetry, essays, and prose.',
  },
  {
    name: 'Others',
    description: 'Additional curated works published by NITHEESH PUBLICATIONS.',
  },
];

export async function ensureDefaultCategories() {
  const { rows } = await query('SELECT COUNT(*) AS total FROM categories');
  if (Number(rows[0]?.total || 0) > 0) return;

  for (const cat of DEFAULT_CATEGORIES) {
    const slug = slugify(cat.name, { lower: true, strict: true });
    await query(
      `INSERT INTO categories (id, name, slug, description, is_active)
       VALUES (?, ?, ?, ?, 1)
       ON CONFLICT (slug) DO NOTHING`,
      [generateUuid(), cat.name, slug, cat.description]
    );
  }
}
