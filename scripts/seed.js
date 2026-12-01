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
  ['Maya Okonkwo', 'maya.okonkwo@example.com', 'Northwind Studio'],
  ['Theo Marchetti', 'theo.marchetti@example.com', 'Kettle & Co'],
  ['Priya Raghunathan', 'priya.r@example.com', 'Loom Analytics'],
  ['Jonas Weber', 'jonas.weber@example.com', 'Signalcraft'],
  ['Amara Bello', 'amara.bello@example.com', 'Fieldwork'],
  ['Lucas Ferreira', 'lucas.ferreira@example.com', 'Pier Nine'],
  ['Hana Takahashi', 'hana.t@example.com', 'Studio Kestrel'],
  ['Elliot Nakamura', 'elliot.n@example.com', 'Half Light'],
  ['Sofia Lindqvist', 'sofia.l@example.com', 'Form & Field'],
  ['Marcus Adeyemi', 'marcus.a@example.com', 'Bridgehouse'],
  ['Ines Duarte', 'ines.duarte@example.com', 'Palma Press'],
  ['Rafael Ortiz', 'rafael.ortiz@example.com', 'Kite Logistics'],
  ['Nina Kowalski', 'nina.k@example.com', 'Threadbare'],
  ['Owen Gallagher', 'owen.g@example.com', 'Signalcraft'],
  ['Yuki Mori', 'yuki.mori@example.com', 'Mori Type'],
  ['Clara Jensen', 'clara.jensen@example.com', 'Northwind Studio'],
  ['Dev Patel', 'dev.patel@example.com', 'Loom Analytics'],
  ['Aisha Karim', 'aisha.karim@example.com', 'Open Circle'],
  ['Tomas Novak', 'tomas.novak@example.com', 'Groundwork'],
  ['Lena Fischer', 'lena.fischer@example.com', 'Kettle & Co'],
  ['Mateo Silva', 'mateo.silva@example.com', 'Pier Nine'],
  ['Zara Haddad', 'zara.haddad@example.com', 'Fieldwork'],
  ['Ben Whitfield', 'ben.whitfield@example.com', 'Half Light'],
  ['Iris van Dijk', 'iris.vandijk@example.com', 'Form & Field'],
  ['Kofi Mensah', 'kofi.mensah@example.com', 'Bridgehouse'],
  ['Sana Mirza', 'sana.mirza@example.com', 'Palma Press'],
  ['Arlo Brennan', 'arlo.brennan@example.com', 'Threadbare'],
  ['Freya Olsen', 'freya.olsen@example.com', 'Mori Type'],
  ['Hugo Laurent', 'hugo.laurent@example.com', 'Open Circle'],
  ['Noor Rahman', 'noor.rahman@example.com', 'Groundwork'],
];

const TICKET_TYPES = ['general', 'general', 'general', 'vip', 'student', 'press', 'staff'];

async function ensureUser(email, fullName, role = 'user') {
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

  const organizer = await ensureUser('organizer@gather.test', 'Rowan Ikande', 'admin');
  const maya = await ensureUser('maya.okonkwo@example.com', 'Maya Okonkwo');
  const theo = await ensureUser('theo.marchetti@example.com', 'Theo Marchetti');

  // --- venues --------------------------------------------------------------
  const venueSpecs = [
    ['The Foundry', '221 SE Ash St', 'Portland, OR', 420, 'Dana Whitcombe', '+1 503 555 0141', 48000,
      'Loading dock on the north side. Rigging points rated for 800 kg.'],
    ['Lantern Hall', '88 Belltown Ave', 'Seattle, WA', 180, 'Sam Oduya', '+1 206 555 0118', 26000,
      'House PA and 12 moving heads included in the rate.'],
    ['Pier 9 Warehouse', 'Pier 9, Embarcadero', 'San Francisco, CA', 900, 'Renata Cruz', '+1 415 555 0177', 72000,
      'Raw space. No heating, so bring a plan for the evening.'],
    ['Studio Kestrel', '14 Kestrel Lane', 'Austin, TX', 60, 'Hana Takahashi', '+1 512 555 0192', 15000,
      'Two rooms, 18 workstations, excellent light.'],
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
      title: 'Signal & Noise',
      slug: 'signal-and-noise',
      summary: 'Two days on the craft of live audio, from rigging to the final decibel.',
      description:
        'A working conference for people who put sound in rooms. Six rooms, forty sessions, and a listening bar that stays open until the last cable is coiled.',
      category: 'conference',
      venue: 0,
      start: at(9, 9),
      end: at(10, 18),
      capacity: 320,
      status: 'published',
      accent: 'indigo',
      sessions: [
        ['Rigging without fear', 9, 9, 0, 'Main Hall', 'Dana Whitcombe'],
        ['Mixing for rooms you cannot see', 9, 11, 30, 'Room 2', 'Lena Fischer'],
        ['The quiet stage: low-SPL design', 9, 14, 0, 'Room 4', 'Yuki Mori'],
        ['Field recording walk', 10, 8, 30, 'The Foundry yard', 'Kofi Mensah'],
        ['Closing panel: what we owe the audience', 10, 16, 0, 'Main Hall', 'Priya Raghunathan'],
      ],
      budget: [
        ['Venue rental, two days', 'venue', 960000, 960000, true],
        ['Catering, 320 covers', 'catering', 1450000, 1384000, false],
        ['PA and backline hire', 'av', 620000, 745000, true],
        ['Print and signage', 'marketing', 180000, 164000, true],
        ['Door crew, 2 days', 'staffing', 320000, 300000, false],
      ],
    },
    {
      title: 'Type Night 14',
      slug: 'type-night-14',
      summary: 'An evening of new letterforms, bad kerning and good arguments.',
      description: 'Four short talks, one type critique, and a table of books you are allowed to touch.',
      category: 'meetup',
      venue: 1,
      start: at(3, 18, 30),
      end: at(3, 22),
      capacity: 140,
      status: 'published',
      accent: 'rose',
      sessions: [
        ['Doors and drinks', 3, 18, 30, 'Foyer', null],
        ['Four new faces', 3, 19, 15, 'Main room', 'Nina Kowalski'],
        ['Live critique, no mercy', 3, 20, 30, 'Main room', 'Yuki Mori'],
        ['Books and close', 3, 21, 30, 'Foyer', null],
      ],
      budget: [
        ['Room and PA', 'venue', 120000, 120000, true],
        ['Drinks and snacks', 'catering', 85000, 91000, true],
        ['Speaker travel', 'logistics', 140000, 98000, false],
      ],
    },
    {
      title: 'Warehouse Sessions Vol. 3',
      slug: 'warehouse-sessions-vol-3',
      summary: 'Three live sets, no support acts, doors at seven.',
      description: 'The third night in the pier series. Standing room only. Bring a jacket.',
      category: 'concert',
      venue: 2,
      start: at(0, 19),
      end: at(1, 1),
      capacity: 700,
      status: 'live',
      accent: 'amber',
      sessions: [
        ['Doors', 0, 19, 0, 'Pier 9', null],
        ['Set one — Half Light', 0, 20, 0, 'Main floor', 'Half Light'],
        ['Set two — Palma Press', 0, 21, 30, 'Main floor', 'Palma Press'],
        ['Set three — Open Circle', 0, 23, 0, 'Main floor', 'Open Circle'],
      ],
      budget: [
        ['Venue and power', 'venue', 720000, 720000, true],
        ['Production and crew', 'av', 1180000, 1240000, true],
        ['Artist fees', 'other', 2400000, 2400000, true],
        ['Security', 'staffing', 460000, 460000, true],
      ],
    },
    {
      title: 'Riso Intensive',
      slug: 'riso-intensive',
      summary: 'One day, two drums, and everything you can print before the ink dries.',
      description: 'A small hands-on workshop. Bring a one-colour file and leave with fifty prints.',
      category: 'workshop',
      venue: 3,
      start: at(21, 10),
      end: at(21, 17),
      capacity: 24,
      status: 'published',
      accent: 'teal',
      sessions: [
        ['Setup and file prep', 21, 10, 0, 'Workroom A', 'Ines Duarte'],
        ['Separations', 21, 12, 30, 'Workroom A', 'Ines Duarte'],
        ['Print run', 21, 14, 30, 'Press room', 'Ines Duarte'],
      ],
      budget: [
        ['Ink and masters', 'logistics', 68000, 62000, true],
        ['Facilitator', 'staffing', 90000, 90000, true],
        ['Paper', 'logistics', 42000, 48000, false],
      ],
    },
    {
      title: 'Open House 2025',
      slug: 'open-house-2025',
      summary: 'The studio doors open to the street for one afternoon.',
      description: 'Completed. Kept on file for the numbers.',
      category: 'expo',
      venue: 0,
      start: at(-40, 12),
      end: at(-40, 19),
      capacity: 200,
      status: 'completed',
      accent: 'slate',
      sessions: [['Doors open', -40, 12, 0, 'Main Hall', null]],
      budget: [
        ['Venue', 'venue', 240000, 240000, true],
        ['Refreshments', 'catering', 180000, 212000, true],
        ['Flyers', 'marketing', 60000, 54000, true],
      ],
    },
    {
      title: 'Harbor Expo',
      slug: 'harbor-expo',
      summary: 'A waterfront trade floor for independent hardware.',
      description: 'Still in planning. Venue hold expires in three weeks.',
      category: 'expo',
      venue: 2,
      start: at(54, 10),
      end: at(56, 18),
      capacity: 1200,
      status: 'draft',
      accent: 'indigo',
      sessions: [],
      budget: [['Venue hold', 'venue', 500000, 0, false]],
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

  // One real account per demo ticket, so "My tickets" is not empty when you sign
  // in as an attendee.
  const ownerByEvent = new Map(
    [
      [0, maya],
      [1, theo],
      [2, maya],
      [4, theo],
    ].filter(([, user]) => Boolean(user)),
  );

  let cursor = 0;

  for (const plan of plans) {
    const event = events[plan.event];
    const owner = ownerByEvent.get(plan.event) ?? null;

    for (let i = 0; i < plan.count; i += 1) {
      const linked = owner && i === 0;
      const [poolName, poolEmail, poolCompany] = NAMES[cursor % NAMES.length];
      cursor += 1;

      const name = linked ? owner.full_name : poolName;
      // Plus-addressing keeps every seeded attendee distinct per event while the
      // name pool stays small enough to read.
      const email = linked ? owner.email : poolEmail.replace('@', `+e${plan.event}${i}@`);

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
          linked ? owner.id : null,
          name,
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
       ($1, $2, 'Warehouse Sessions is live', 'Doors opened at 19:00. 214 registered, 138 already through.', 'success', now() - interval '2 hours'),
       ($1, $3, 'Riso Intensive is nearly full', '24 of 24 seats confirmed and 5 people waiting. Consider a second date.', 'warning', now() - interval '5 hours'),
       ($1, $4, 'Harbor Expo is still a draft', 'The venue hold expires in three weeks. Publish it or release the date.', 'info', now() - interval '1 day'),
       ($5, $2, 'You are in', 'Your ticket for Warehouse Sessions Vol. 3 is confirmed. Code will be on your ticket page.', 'success', now() - interval '3 days'),
       ($6, $7, 'Type Night 14 confirmed', 'You are registered for Type Night 14. Doors at 18:30.', 'success', now() - interval '4 days')`,
    [organizer.id, events[2].id, events[3].id, events[5].id, maya.id, theo.id, events[1].id],
  );

  const counted = await query('select count(*)::int as count from registrations');
  console.log(`Seeded ${venues.length} venues, ${events.length} events and ${counted.rows[0].count} registrations.`);
  console.log('Sign in as organizer@gather.test / password123 (organizer)');
  console.log('Or as maya.okonkwo@example.com / password123 (attendee)');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
