import '../src/env.js';
import { pool, query } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { ticketCode } from '../src/lib.js';

const DEMO_ADMIN = {
  email: 'demo@eventure.app',
  password: 'Eventure2026!',
  fullName: 'Alex Rivera (Demo Organizer)',
  role: 'admin',
};

const DEMO_STAFF = {
  email: 'staff@eventure.app',
  password: 'Eventure2026!',
  fullName: 'Sam Chen (Door Staff)',
  role: 'staff',
};

const DEMO_SLUGS = [
  'eventure-devfest-live',
  'design-systems-lab',
  'signal-and-noise-summit',
  'harbor-hardware-expo',
  'autumn-creators-showcase',
];

const DEMO_TICKET_CODES = {
  liveReadyToScan: 'EVT-DEMO2026',
  liveVipWalkIn: 'EVT-VIP2026A',
  waitlistLead: 'EVT-WAIT2026',
};

const NAMES = [
  ['Maya Okonkwo', 'maya.okonkwo@demo.eventure.app', 'Northwind Studio'],
  ['Theo Marchetti', 'theo.marchetti@demo.eventure.app', 'Kettle & Co'],
  ['Priya Raghunathan', 'priya.r@demo.eventure.app', 'Loom Analytics'],
  ['Jonas Weber', 'jonas.weber@demo.eventure.app', 'Signalcraft'],
  ['Amara Bello', 'amara.bello@demo.eventure.app', 'Fieldwork'],
  ['Lucas Ferreira', 'lucas.ferreira@demo.eventure.app', 'Pier Nine'],
  ['Hana Takahashi', 'hana.t@demo.eventure.app', 'Studio Kestrel'],
  ['Elliot Nakamura', 'elliot.n@demo.eventure.app', 'Half Light'],
  ['Sofia Lindqvist', 'sofia.l@demo.eventure.app', 'Form & Field'],
  ['Marcus Adeyemi', 'marcus.a@demo.eventure.app', 'Bridgehouse'],
  ['Ines Duarte', 'ines.duarte@demo.eventure.app', 'Palma Press'],
  ['Rafael Ortiz', 'rafael.ortiz@demo.eventure.app', 'Kite Logistics'],
  ['Nina Kowalski', 'nina.k@demo.eventure.app', 'Threadbare'],
  ['Owen Gallagher', 'owen.g@demo.eventure.app', 'Signalcraft'],
  ['Yuki Mori', 'yuki.mori@demo.eventure.app', 'Mori Type'],
  ['Clara Jensen', 'clara.jensen@demo.eventure.app', 'Northwind Studio'],
  ['Dev Patel', 'dev.patel@demo.eventure.app', 'Loom Analytics'],
  ['Aisha Karim', 'aisha.karim@demo.eventure.app', 'Open Circle'],
  ['Tomas Novak', 'tomas.novak@demo.eventure.app', 'Groundwork'],
  ['Lena Fischer', 'lena.fischer@demo.eventure.app', 'Kettle & Co'],
];

const TICKET_MIX = ['general', 'general', 'general', 'vip', 'student', 'speaker', 'press', 'staff'];

function at(offsetDays, hour = 9, minute = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, minute, 0, 0);
  return date;
}

async function upsertUser({ email, password, fullName, role }) {
  const passwordHash = hashPassword(password);
  const { rows } = await query(
    `insert into users (email, password_hash, full_name, role)
     values ($1, $2, $3, $4)
     on conflict (email) do update
       set password_hash = excluded.password_hash,
           full_name = excluded.full_name,
           role = excluded.role
     returning id, email, full_name, role`,
    [email, passwordHash, fullName, role],
  );
  return rows[0];
}

async function ensureVenue(spec) {
  const { rows: existing } = await query('select * from venues where lower(name) = lower($1) limit 1', [spec.name]);
  if (existing[0]) return existing[0];
  const { rows } = await query(
    `insert into venues (name, address, city, capacity, contact_name, contact_phone, hourly_rate_cents, notes)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     returning *`,
    [
      spec.name,
      spec.address,
      spec.city,
      spec.capacity,
      spec.contactName,
      spec.contactPhone,
      spec.rate,
      spec.notes,
    ],
  );
  return rows[0];
}

async function main() {
  const organizer = await upsertUser(DEMO_ADMIN);
  const staff = await upsertUser(DEMO_STAFF);

  // Remove only previous demo events (by slug) so personal/custom workspace data stays untouched.
  await query('delete from events where slug = any($1::text[])', [DEMO_SLUGS]);
  await query('delete from notifications where user_id = any($1::uuid[])', [[organizer.id, staff.id]]);

  const venues = {};
  const venueSpecs = [
    {
      key: 'foundry',
      name: 'The Foundry Hall',
      address: '221 SE Ash St',
      city: 'Portland, OR',
      capacity: 300,
      contactName: 'Dana Whitcombe',
      contactPhone: '+1 503 555 0141',
      rate: 48000,
      notes: 'Main hall + mezzanine. Loading dock on north side.',
    },
    {
      key: 'kestrel',
      name: 'Studio Kestrel',
      address: '14 Kestrel Lane',
      city: 'Austin, TX',
      capacity: 40,
      contactName: 'Hana Takahashi',
      contactPhone: '+1 512 555 0192',
      rate: 16000,
      notes: 'Hands-on workshop lab with 24 studio workstations.',
    },
    {
      key: 'pier9',
      name: 'Pier 9 Pavilion',
      address: 'Pier 9, Embarcadero',
      city: 'San Francisco, CA',
      capacity: 750,
      contactName: 'Renata Cruz',
      contactPhone: '+1 415 555 0177',
      rate: 72000,
      notes: 'Waterfront convention pavilion with dual rigging bays.',
    },
  ];

  for (const spec of venueSpecs) {
    venues[spec.key] = await ensureVenue(spec);
  }

  const now = new Date();
  const liveStart = new Date(now.getTime() - 2 * 3600000);
  const liveEnd = new Date(now.getTime() + 6 * 3600000);

  const eventSpecs = [
    {
      title: 'Eventure DevFest Live',
      slug: 'eventure-devfest-live',
      summary: 'Live developer showcase, lightning demos, and hands-on architecture clinics happening right now.',
      description:
        'Doors are open! Show your QR code at the front desk for instant entry. Main stage keynotes run all afternoon with live Q&A.',
      category: 'conference',
      venue: venues.foundry.id,
      startsAt: liveStart,
      endsAt: liveEnd,
      capacity: 220,
      status: 'live',
      accent: 'rose',
      plan: { confirmed: 182, checkedIn: 128, waitlisted: 0 },
      specialGuests: [
        {
          name: 'Jordan Reyes',
          email: 'jordan.reyes@demo.eventure.app',
          company: 'Acme Cloud',
          ticketType: 'vip',
          status: 'confirmed',
          ticketCode: DEMO_TICKET_CODES.liveReadyToScan,
          checkedIn: false,
        },
        {
          name: 'Elena Park',
          email: 'elena.park@demo.eventure.app',
          company: 'Signalcraft',
          ticketType: 'speaker',
          status: 'confirmed',
          ticketCode: DEMO_TICKET_CODES.liveVipWalkIn,
          checkedIn: false,
        },
      ],
      sessions: [
        ['Doors & coffee', new Date(liveStart.getTime()), new Date(liveStart.getTime() + 45 * 60000), 'Main Foyer', null, 220, 'Badge pickup & coffee station'],
        ['Opening keynote: Zero-friction event ops', new Date(liveStart.getTime() + 60 * 60000), new Date(liveStart.getTime() + 120 * 60000), 'Main Stage', 'Priya Raghunathan', 220, 'Check wireless lavalier 10 min early'],
        ['Realtime architecture clinic', new Date(liveStart.getTime() + 150 * 60000), new Date(liveStart.getTime() + 225 * 60000), 'Studio B', 'Jonas Weber', 80, 'Whiteboard + HDMI adapter ready'],
        ['Hackathon finals & awards', new Date(liveStart.getTime() + 260 * 60000), new Date(liveStart.getTime() + 330 * 60000), 'Main Stage', 'Alex Rivera', 220, 'Confirm stage timer display'],
      ],
      budget: [
        ['Main hall hire', 'venue', 480000, 480000, true, 'Paid via wire'],
        ['AV & live streaming rig', 'av', 360000, 395000, true, 'Added backup encoder'],
        ['Barista & lunch catering', 'catering', 520000, 490000, false, 'Invoice #DEV-204 due Friday'],
        ['Door staff & signage', 'staffing', 180000, 175000, true, '4 door coordinators'],
      ],
      announcements: [
        {
          audience: 'confirmed',
          title: 'Doors are open — use the Ash St entrance',
          body: 'Have your QR code ready on your phone for 1-second express check-in.',
          kind: 'info',
          recipientCount: 184,
          emailedCount: 184,
        },
      ],
    },
    {
      title: 'Design Systems Lab',
      slug: 'design-systems-lab',
      summary: 'Intensive hands-on workshop on tokens, motion budgets, and accessible component libraries.',
      description:
        'Small-group studio session capped at 24 seats so every attendee gets direct critique. Currently full — join the waitlist to move up automatically if a seat opens.',
      category: 'workshop',
      venue: venues.kestrel.id,
      startsAt: at(4, 10, 0),
      endsAt: at(4, 16, 30),
      capacity: 24,
      status: 'published',
      accent: 'amber',
      plan: { confirmed: 24, checkedIn: 0, waitlisted: 5 },
      specialGuests: [
        {
          name: 'Devon Brooks',
          email: 'devon.brooks@demo.eventure.app',
          company: 'Form & Field',
          ticketType: 'general',
          status: 'waitlisted',
          ticketCode: DEMO_TICKET_CODES.waitlistLead,
          checkedIn: false,
        },
      ],
      sessions: [
        ['Token architecture & themes', at(4, 10, 0), at(4, 12, 0), 'Workroom A', 'Hana Takahashi', 24, 'Share Figma token starter kit'],
        ['Micro-interactions & motion budgets', at(4, 13, 30), at(4, 15, 30), 'Workroom A', 'Sofia Lindqvist', 24, 'Test prefers-reduced-motion live'],
      ],
      budget: [
        ['Studio Kestrel day booking', 'venue', 160000, 160000, true, null],
        ['Workshop kits & catering', 'catering', 95000, 92000, false, 'Final headcount confirmed'],
        ['Lead facilitator honorarium', 'staffing', 120000, 120000, true, null],
      ],
      announcements: [],
    },
    {
      title: 'Signal & Noise Summit',
      slug: 'signal-and-noise-summit',
      summary: 'Two days on live production craft, spatial sound, and stage engineering.',
      description:
        'Open for public RSVP! Six tracks, forty talks, and live hardware demos on the pier floor. Invite guests directly or browse the public directory.',
      category: 'conference',
      venue: venues.pier9.id,
      startsAt: at(11, 9, 0),
      endsAt: at(12, 18, 0),
      capacity: 320,
      status: 'published',
      accent: 'indigo',
      plan: { confirmed: 196, checkedIn: 0, waitlisted: 0 },
      specialGuests: [],
      sessions: [
        ['Rigging without fear', at(11, 9, 30), at(11, 10, 45), 'Main Pavilion', 'Dana Whitcombe', 320, 'Confirm 800kg load test cert'],
        ['Mixing for rooms you cannot see', at(11, 11, 30), at(11, 12, 45), 'Bay 2', 'Lena Fischer', 120, null],
        ['Closing panel: what we owe the audience', at(12, 16, 0), at(12, 17, 15), 'Main Pavilion', 'Yuki Mori', 320, '4 handheld mics'],
      ],
      budget: [
        ['Pier 9 two-day rental', 'venue', 720000, 720000, true, null],
        ['PA & backline hire', 'av', 580000, 710000, true, 'Upgraded line array — over estimate'],
        ['Catering, 320 covers', 'catering', 960000, 915000, false, '50% deposit pending'],
        ['Print & wayfinding', 'marketing', 160000, 145000, true, null],
      ],
      announcements: [
        {
          audience: 'confirmed',
          title: 'Full schedule & room map now live',
          body: 'Check the invitation page to download the calendar file and preview all sessions.',
          kind: 'success',
          recipientCount: 196,
          emailedCount: 196,
        },
      ],
    },
    {
      title: 'Harbor Hardware Expo',
      slug: 'harbor-hardware-expo',
      summary: 'Waterfront trade floor for independent hardware makers and robotics teams.',
      description: 'Currently in planning draft. Publish when exhibitor booths and venue hold are finalized.',
      category: 'expo',
      venue: venues.pier9.id,
      startsAt: at(28, 10, 0),
      endsAt: at(29, 18, 0),
      capacity: 500,
      status: 'draft',
      accent: 'teal',
      plan: { confirmed: 0, checkedIn: 0, waitlisted: 0 },
      specialGuests: [],
      sessions: [
        ['Exhibitor load-in & safety check', at(28, 8, 0), at(28, 9, 30), 'Loading Bay', null, 80, 'Confirm forklift schedule'],
      ],
      budget: [
        ['Venue hold deposit', 'venue', 450000, 150000, false, 'Hold expires in 14 days'],
        ['Booth power distribution', 'logistics', 280000, 0, false, 'Awaiting vendor quote'],
      ],
      announcements: [],
    },
    {
      title: 'Autumn Creators Showcase',
      slug: 'autumn-creators-showcase',
      summary: 'Evening exhibition of independent type, risograph zines, and interactive installations.',
      description: 'Completed showcase kept on file for historical turnout and budget benchmarks.',
      category: 'festival',
      venue: venues.foundry.id,
      startsAt: at(-18, 17, 0),
      endsAt: at(-18, 22, 0),
      capacity: 180,
      status: 'completed',
      accent: 'slate',
      plan: { confirmed: 164, checkedIn: 151, waitlisted: 0 },
      specialGuests: [],
      sessions: [
        ['Exhibition doors', at(-18, 17, 0), at(-18, 18, 0), 'Main Hall', null, 180, null],
        ['Artist lightning talks', at(-18, 19, 0), at(-18, 20, 30), 'Main Hall', 'Ines Duarte', 180, null],
      ],
      budget: [
        ['Venue rental', 'venue', 240000, 240000, true, null],
        ['Refreshments & bar', 'catering', 210000, 198000, true, null],
        ['Lighting & signage', 'marketing', 90000, 86000, true, null],
      ],
      announcements: [],
    },
  ];

  let cursor = 0;
  const createdEvents = {};

  for (const spec of eventSpecs) {
    const { rows } = await query(
      `insert into events
         (title, slug, summary, description, category, venue_id, organizer_id,
          starts_at, ends_at, capacity, status, accent)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       returning *`,
      [
        spec.title,
        spec.slug,
        spec.summary,
        spec.description,
        spec.category,
        spec.venue,
        organizer.id,
        spec.startsAt,
        spec.endsAt,
        spec.capacity,
        spec.status,
        spec.accent,
      ],
    );
    const event = rows[0];
    createdEvents[spec.slug] = event;

    for (const [title, starts, ends, room, speaker, cap, notes] of spec.sessions) {
      await query(
        `insert into event_sessions (event_id, title, starts_at, ends_at, room, speaker, capacity, notes)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [event.id, title, starts, ends, room, speaker, cap, notes],
      );
    }

    for (const [label, category, planned, actual, paid, notes] of spec.budget) {
      await query(
        `insert into budget_items (event_id, label, category, planned_cents, actual_cents, paid, notes)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [event.id, label, category, planned, actual, paid, notes],
      );
    }

    for (const ann of spec.announcements) {
      await query(
        `insert into event_announcements
           (event_id, sent_by, audience, title, body, kind, recipient_count, emailed_count, failed_count, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, 0, now() - interval '90 minutes')`,
        [event.id, organizer.id, ann.audience, ann.title, ann.body, ann.kind, ann.recipientCount, ann.emailedCount],
      );
    }

    // Insert predictable special demo guests first (for effortless live door scanning / waitlist demo).
    for (const guest of spec.specialGuests) {
      await query(
        `insert into registrations
           (event_id, attendee_name, attendee_email, company, ticket_type, status, ticket_code, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, now() - interval '3 hours')`,
        [event.id, guest.name, guest.email, guest.company, guest.ticketType, guest.status, guest.ticketCode],
      );
    }

    // Bulk demo attendees
    const totalToCreate = spec.plan.confirmed + spec.plan.waitlisted;
    for (let i = 0; i < totalToCreate; i += 1) {
      const [baseName, baseEmail, company] = NAMES[cursor % NAMES.length];
      cursor += 1;
      const email = baseEmail.replace('@', `+${spec.slug.slice(0, 6)}${i}@`);
      const isWaitlisted = i >= spec.plan.confirmed;
      const isCheckedIn = !isWaitlisted && i < spec.plan.checkedIn;
      const createdAt = new Date(Date.now() - ((i % 12) + 1) * 86400000 - i * 1800000);

      let checkedInAt = null;
      let checkedOutAt = null;
      if (isCheckedIn) {
        if (spec.status === 'live') {
          // Make the top 6 check-ins super recent (minutes ago) so "At the door" looks fresh!
          const minutesAgo = i < 6 ? (i + 1) * 3 : 20 + i;
          checkedInAt = new Date(Date.now() - minutesAgo * 60000);
        } else {
          checkedInAt = new Date(spec.startsAt.getTime() + i * 45000);
          checkedOutAt = spec.status === 'completed' ? new Date(spec.endsAt.getTime()) : null;
        }
      }

      const { rows: regRows } = await query(
        `insert into registrations
           (event_id, attendee_name, attendee_email, company, ticket_type, status, ticket_code,
            created_at, checked_in_at, checked_out_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         returning id`,
        [
          event.id,
          baseName,
          email,
          company,
          TICKET_MIX[i % TICKET_MIX.length],
          isWaitlisted ? 'waitlisted' : 'confirmed',
          ticketCode(),
          createdAt,
          checkedInAt,
          checkedOutAt,
        ],
      );

      if (isCheckedIn) {
        await query(
          `insert into attendance_logs (event_id, registration_id, action, method, recorded_by, created_at)
           values ($1, $2, 'check_in', $3, $4, $5)`,
          [event.id, regRows[0].id, i % 5 === 0 ? 'manual' : 'qr', staff.id, checkedInAt],
        );
      }
    }
  }

  // Helpful organizer notifications for the live bell badge
  await query(
    `insert into notifications (user_id, event_id, title, body, kind, created_at)
     values
       ($1, $2, 'Eventure DevFest Live is underway', '128 of 184 confirmed guests have already checked in at The Foundry Hall.', 'success', now() - interval '12 minutes'),
       ($1, $3, 'Design Systems Lab is full (6 waitlisted)', '24/24 seats taken. Raise capacity or duplicate the workshop to capture waitlist demand.', 'warning', now() - interval '48 minutes'),
       ($1, $4, 'Signal & Noise AV spend over plan', 'PA & backline hire landed $1,300 over initial estimate.', 'alert', now() - interval '3 hours'),
       ($1, $5, 'Harbor Hardware Expo is still a draft', 'Publish the event to open public RSVPs and share the invite QR.', 'info', now() - interval '6 hours')`,
    [
      organizer.id,
      createdEvents['eventure-devfest-live'].id,
      createdEvents['design-systems-lab'].id,
      createdEvents['signal-and-noise-summit'].id,
      createdEvents['harbor-hardware-expo'].id,
    ],
  );

  console.log('\nDemo workspace ready! (Your existing personal accounts & custom events were preserved.)\n');
  console.log(`  Organizer (admin): ${DEMO_ADMIN.email} / ${DEMO_ADMIN.password}`);
  console.log(`  Door Crew (staff): ${DEMO_STAFF.email} / ${DEMO_STAFF.password}`);
  console.log(`  Ready-to-scan live ticket: ${DEMO_TICKET_CODES.liveReadyToScan} (Jordan Reyes — VIP)`);
  console.log(`  Second live ticket:        ${DEMO_TICKET_CODES.liveVipWalkIn} (Elena Park — Speaker)`);
  console.log(`  Waitlisted ticket:         ${DEMO_TICKET_CODES.waitlistLead} (Devon Brooks — Design Systems Lab)`);
  console.log('\nRun `npm run seed:demo` anytime before your presentation to reset demo dates & tickets.\n');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
