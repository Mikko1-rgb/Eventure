import '../src/env.js';
import { pool, query } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { ticketCode } from '../src/lib.js';

const DAY = 86400000;

function at(offsetDays, hour = 9, minute = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, minute, 0, 0);
  return date;
}

const NAMES = [
  ['Marco Reyes', 'marco.reyes@example.com', 'BayanTech Labs'],
  ['Camille Bautista', 'camille.bautista@example.com', 'Kape & Code Studio'],
  ['Paolo Mendoza', 'paolo.mendoza@example.com', 'Tala Analytics PH'],
  ['Trisha Aquino', 'trisha.aquino@example.com', 'Silangan Creative'],
  ['Rafael Villanueva', 'rafael.v@example.com', 'Likha Works'],
  ['Bianca Dela Cruz', 'bianca.delacruz@example.com', 'BGC Foundry'],
  ['Lorenzo Navarro', 'lorenzo.n@example.com', 'Sugbo Digital'],
  ['Andrea Lim', 'andrea.lim@example.com', 'Manila Type Collective'],
  ['Gabriel Tan', 'gabriel.tan@example.com', 'PinoyCloud Systems'],
  ['Katrina Soriano', 'katrina.s@example.com', 'Escolta Press'],
  ['Miguel Castro', 'miguel.castro@example.com', 'Lakbay Logistics'],
  ['Patricia Go', 'patricia.go@example.com', 'Hiraya Design Co.'],
  ['Joshua Ramos', 'joshua.ramos@example.com', 'Alon Audio Labs'],
  ['Clarisse Ocampo', 'clarisse.o@example.com', 'Silangan Creative'],
  ['Daniel Mercado', 'daniel.mercado@example.com', 'Tala Analytics PH'],
  ['Sofia Pangilinan', 'sofia.p@example.com', 'BayanTech Labs'],
  ['Carlo Torres', 'carlo.torres@example.com', 'Davao Makers Guild'],
  ['Mikaela Ong', 'mikaela.ong@example.com', 'Kape & Code Studio'],
  ['Andres Pascual', 'andres.p@example.com', 'Maynila Labs'],
  ['Isabelle Flores', 'isabelle.flores@example.com', 'Hiraya Design Co.'],
  ['Mateo Salazar', 'mateo.salazar@example.com', 'BGC Foundry'],
  ['Hannah Evangelista', 'hannah.e@example.com', 'Likha Works'],
  ['Vincent Domingo', 'vincent.d@example.com', 'Alon Audio Labs'],
  ['Alyssa Aguilar', 'alyssa.aguilar@example.com', 'Manila Type Collective'],
  ['Jericho Alcaraz', 'jericho.a@example.com', 'Davao Makers Guild'],
  ['Nicole Santiago', 'nicole.s@example.com', 'Escolta Press'],
  ['Kenneth Magbanua', 'kenneth.m@example.com', 'Lakbay Logistics'],
  ['Bea Castillo', 'bea.castillo@example.com', 'Sugbo Digital'],
  ['Francis De Leon', 'francis.deleon@example.com', 'PinoyCloud Systems'],
  ['Lianne Morales', 'lianne.morales@example.com', 'Maynila Labs'],
];

const TICKET_TYPES = ['general', 'general', 'general', 'vip', 'student', 'press', 'staff'];

async function ensureUser(email, fullName, role = 'admin') {
  const { rows } = await query('select id, email, full_name, role from users where email = $1', [email]);
  if (rows[0]) return rows[0];
  const { rows: created } = await query(
    'insert into users (email, password_hash, full_name, role) values ($1, $2, $3, $4) returning *',
    [email, hashPassword('password123'), fullName, role],
  );
  return created[0];
}

async function main() {
  const { rows: existing } = await query('select count(*)::int as count from events');
  if (existing[0].count > 0 && !process.argv.includes('--force')) {
    console.log('Data already present. Run `npm run seed -- --force` to wipe and reseed.');
    return;
  }

  if (process.argv.includes('--force')) {
    await query(`truncate attendance_logs, budget_items, notifications, event_sessions,
                 registrations, events, venues restart identity cascade`);
    console.log('Cleared existing event data.');
  }

  const organizer = await ensureUser('organizer@gather.test', 'Ramon Bautista', 'admin');

  // --- venues --------------------------------------------------------------
  const venueSpecs = [
    ['Whitespace Manila', '2314 Chino Roces Ave Ext', 'Makati, Metro Manila', 420, 'Clarissa Mendoza', '+63 917 842 1904', 9500000,
      'Loading bay along Chino Roces. Rigging points rated for 800 kg.'],
    ['Davao Waterfront Hall', 'J.P. Laurel Ave, Bajada', 'Davao City, Davao del Sur', 180, 'Jericho Alcaraz', '+63 918 521 3048', 5500000,
      'House PA and 12 moving heads included in the day rate.'],
    ['Manila Bay Pavilion', 'Seaside Blvd, Mall of Asia Complex', 'Pasay, Metro Manila', 900, 'Renata Cruz', '+63 917 609 4412', 18500000,
      'Bayfront convention hall with dual rigging bays and standby genset.'],
    ['Sugbo Design Lab', '8F Mabuhay Tower, Cebu IT Park', 'Cebu City, Cebu', 60, 'Tricia Navarro', '+63 917 318 7720', 2800000,
      'Two studio rooms, 24 workstations, fiber internet and natural light.'],
  ];

  const venues = [];
  for (const [name, address, city, capacity, contactName, contactPhone, rate, notes] of venueSpecs) {
    const { rows } = await query(
      `insert into venues (name, address, city, capacity, contact_name, contact_phone, hourly_rate_cents, notes)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
      [name, address, city, capacity, contactName, contactPhone, rate, notes],
    );
    venues.push(rows[0]);
  }

  // --- events --------------------------------------------------------------
  const eventSpecs = [
    {
      title: 'Tunog at Tanghalan',
      slug: 'tunog-at-tanghalan',
      summary: 'Two days on the craft of live audio in Manila, from rigging to the final decibel.',
      description:
        'A working conference for Filipino sound engineers and production crews. Six rooms, forty sessions, and a listening lounge open until the last cable is coiled.',
      category: 'conference',
      venue: 0,
      start: at(9, 9),
      end: at(10, 18),
      capacity: 320,
      status: 'published',
      accent: 'indigo',
      sessions: [
        ['Rigging without fear', 9, 9, 0, 'Main Hall', 'Clarissa Mendoza'],
        ['Mixing for rooms you cannot see', 9, 11, 30, 'Room 2', 'Joshua Ramos'],
        ['The quiet stage: low-SPL design', 9, 14, 0, 'Room 4', 'Andrea Lim'],
        ['Field recording walk along Chino Roces', 10, 8, 30, 'Whitespace Courtyard', 'Jericho Alcaraz'],
        ['Closing panel: what we owe the audience', 10, 16, 0, 'Main Hall', 'Paolo Mendoza'],
      ],
      budget: [
        ['Venue rental, two days', 'venue', 19000000, 19000000, true],
        ['Catering, 320 pax', 'catering', 28800000, 27400000, false],
        ['PA and backline hire', 'av', 14500000, 17800000, true],
        ['Print and wayfinding', 'marketing', 4200000, 3850000, true],
        ['Door crew, 2 days', 'staffing', 6400000, 6000000, false],
      ],
    },
    {
      title: 'Escolta Type Night 14',
      slug: 'escolta-type-night-14',
      summary: 'An evening of Filipino letterforms, bad kerning, and good arguments.',
      description: 'Four short talks, one live type critique, and a table of zines and specimen books you are allowed to touch.',
      category: 'meetup',
      venue: 1,
      start: at(3, 18, 30),
      end: at(3, 22),
      capacity: 140,
      status: 'published',
      accent: 'rose',
      sessions: [
        ['Doors and kapeng barako', 3, 18, 30, 'Foyer', null],
        ['Four new local typefaces', 3, 19, 15, 'Main Hall', 'Katrina Soriano'],
        ['Live critique, no mercy', 3, 20, 30, 'Main Hall', 'Andrea Lim'],
        ['Zine swap and close', 3, 21, 30, 'Foyer', null],
      ],
      budget: [
        ['Hall and house PA', 'venue', 5500000, 5500000, true],
        ['Merienda and refreshments', 'catering', 3200000, 3450000, true],
        ['Speaker flights (MNL–DVO)', 'logistics', 3600000, 2850000, false],
      ],
    },
    {
      title: 'Manila Bay Sessions Vol. 3',
      slug: 'manila-bay-sessions-vol-3',
      summary: 'Three live OPM indie sets, no support acts, doors at seven.',
      description: 'The third night in the bayfront showcase series. Standing room only along Seaside Blvd.',
      category: 'concert',
      venue: 2,
      start: at(0, 19),
      end: at(1, 1),
      capacity: 700,
      status: 'live',
      accent: 'amber',
      sessions: [
        ['Doors', 0, 19, 0, 'Manila Bay Pavilion', null],
        ['Set one — Alon Collective', 0, 20, 0, 'Main floor', 'Alon Collective'],
        ['Set two — Escolta Brass', 0, 21, 30, 'Main floor', 'Escolta Brass'],
        ['Set three — Hiraya Sound', 0, 23, 0, 'Main floor', 'Hiraya Sound'],
      ],
      budget: [
        ['Pavilion and standby genset', 'venue', 18500000, 18500000, true],
        ['Production, lights and crew', 'av', 26000000, 28500000, true],
        ['Artist talent fees', 'other', 45000000, 45000000, true],
        ['Event marshals & security', 'staffing', 9200000, 9200000, true],
      ],
    },
    {
      title: 'Sugbo Riso Intensive',
      slug: 'sugbo-riso-intensive',
      summary: 'One day in Cebu IT Park, two drums, and everything you can print before the ink dries.',
      description: 'A small hands-on workshop. Bring a one-colour file and leave with fifty risograph prints.',
      category: 'workshop',
      venue: 3,
      start: at(21, 10),
      end: at(21, 17),
      capacity: 24,
      status: 'published',
      accent: 'teal',
      sessions: [
        ['Setup and file prep', 21, 10, 0, 'Workroom A', 'Katrina Soriano'],
        ['Colour separations', 21, 12, 30, 'Workroom A', 'Katrina Soriano'],
        ['Print run', 21, 14, 30, 'Press room', 'Katrina Soriano'],
      ],
      budget: [
        ['Soy ink and masters', 'logistics', 1800000, 1650000, true],
        ['Facilitator honorarium', 'staffing', 2500000, 2500000, true],
        ['Archival paper stock', 'logistics', 1200000, 1380000, false],
      ],
    },
    {
      title: 'Makati Open House 2025',
      slug: 'makati-open-house-2025',
      summary: 'The Chino Roces studio doors open to the street for one afternoon.',
      description: 'Completed. Kept on file for historical attendance and budget benchmarks.',
      category: 'expo',
      venue: 0,
      start: at(-40, 12),
      end: at(-40, 19),
      capacity: 200,
      status: 'completed',
      accent: 'slate',
      sessions: [['Doors open', -40, 12, 0, 'Main Hall', null]],
      budget: [
        ['Venue', 'venue', 6500000, 6500000, true],
        ['Merienda & coffee bar', 'catering', 4800000, 5250000, true],
        ['Posters & social promos', 'marketing', 1800000, 1620000, true],
      ],
    },
    {
      title: 'Manila Bay Hardware Expo',
      slug: 'manila-bay-hardware-expo',
      summary: 'A bayfront trade floor for Philippine hardware makers and robotics teams.',
      description: 'Still in planning. Venue pencil booking expires in three weeks.',
      category: 'expo',
      venue: 2,
      start: at(54, 10),
      end: at(56, 18),
      capacity: 1200,
      status: 'draft',
      accent: 'indigo',
      sessions: [],
      budget: [['Venue pencil booking', 'venue', 15000000, 0, false]],
    },
  ];

  const events = [];
  for (const spec of eventSpecs) {
    const { rows } = await query(
      `insert into events (title, slug, summary, description, category, venue_id, organizer_id,
                           starts_at, ends_at, capacity, status, accent)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning *`,
      [
        spec.title, spec.slug, spec.summary, spec.description, spec.category,
        venues[spec.venue].id, organizer.id, spec.start, spec.end, spec.capacity,
        spec.status, spec.accent,
      ],
    );
    const event = rows[0];
    events.push(event);

    for (const [title, offset, hour, minute, room, speaker] of spec.sessions) {
      const starts = at(offset, hour, minute);
      const ends = new Date(starts.getTime() + 75 * 60000);
      await query(
        `insert into event_sessions (event_id, title, starts_at, ends_at, room, speaker, capacity)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [event.id, title, starts, ends, room, speaker, null],
      );
    }

    for (const [label, category, planned, actual, paid] of spec.budget) {
      await query(
        `insert into budget_items (event_id, label, category, planned_cents, actual_cents, paid)
         values ($1, $2, $3, $4, $5, $6)`,
        [event.id, label, category, planned, actual, paid],
      );
    }
  }

  // --- registrations -------------------------------------------------------
  // Fill rates chosen so the dashboard has something to show: one near-full
  // workshop, one busy live show, one finished event with a real turnout.
  const plans = [
    { event: 0, count: 148, checkedIn: 0, waitlisted: 0 },
    { event: 1, count: 96, checkedIn: 0, waitlisted: 0 },
    { event: 2, count: 214, checkedIn: 138, waitlisted: 0 },
    { event: 3, count: 24, checkedIn: 0, waitlisted: 5 },
    { event: 4, count: 164, checkedIn: 151, waitlisted: 0 },
  ];

  let cursor = 0;

  for (const plan of plans) {
    const event = events[plan.event];

    for (let i = 0; i < plan.count; i += 1) {
      const [poolName, poolEmail, poolCompany] = NAMES[cursor % NAMES.length];
      cursor += 1;

      // Plus-addressing keeps every seeded attendee distinct per event while the
      // name pool stays small enough to read.
      const email = poolEmail.replace('@', `+e${plan.event}${i}@`);

      const waitlisted = i >= plan.count - plan.waitlisted;
      const checkedIn = !waitlisted && i < plan.checkedIn;
      const createdAt = new Date(Date.now() - Math.floor(Math.random() * 13) * DAY - i * 3600000);

      const { rows } = await query(
        `insert into registrations
           (event_id, user_id, attendee_name, attendee_email, company, ticket_type, status,
            ticket_code, created_at, checked_in_at, checked_out_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
        [
          event.id,
          null,
          poolName,
          email,
          poolCompany,
          TICKET_TYPES[i % TICKET_TYPES.length],
          waitlisted ? 'waitlisted' : 'confirmed',
          ticketCode(),
          createdAt,
          checkedIn ? new Date(event.starts_at.getTime() + i * 90000) : null,
          checkedIn && plan.event === 4 ? new Date(event.ends_at.getTime()) : null,
        ],
      );

      if (checkedIn) {
        await query(
          `insert into attendance_logs (event_id, registration_id, action, method, recorded_by, created_at)
           values ($1, $2, 'check_in', $3, $4, $5)`,
          [
            event.id,
            rows[0].id,
            i % 4 === 0 ? 'manual' : 'qr',
            organizer.id,
            new Date(event.starts_at.getTime() + i * 90000),
          ],
        );
      }
    }
  }

  // --- notifications -------------------------------------------------------
  await query(
    `insert into notifications (user_id, event_id, title, body, kind, created_at)
     values
       ($1, $2, 'Manila Bay Sessions is live', 'Doors opened at 19:00. 214 registered, 138 already through.', 'success', now() - interval '2 hours'),
       ($1, $3, 'Sugbo Riso Intensive is nearly full', '24 of 24 seats confirmed and 5 people waiting. Consider a second date.', 'warning', now() - interval '5 hours'),
       ($1, $4, 'Manila Bay Hardware Expo is still a draft', 'The venue pencil booking expires in three weeks. Publish it or release the date.', 'info', now() - interval '1 day')`,
    [organizer.id, events[2].id, events[3].id, events[5].id],
  );

  const counted = await query('select count(*)::int as count from registrations');
  console.log(`Seeded ${venues.length} Philippine venues, ${events.length} events and ${counted.rows[0].count} registrations.`);
  console.log('Sign in as organizer@gather.test / password123 (organizer)');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
