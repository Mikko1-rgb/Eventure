import '../src/env.js';
import { pool, query } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { ticketCode } from '../src/lib.js';

const DEMO_ADMIN = {
  email: 'demo@eventure.app',
  password: 'Eventure2026!',
  fullName: 'Miguel Santos (Demo Organizer)',
  role: 'admin',
};

const DEMO_STAFF = {
  email: 'staff@eventure.app',
  password: 'Eventure2026!',
  fullName: 'Bea Villanueva (Door Staff)',
  role: 'staff',
};

const DEMO_SLUGS = [
  'manila-devfest-live',
  'cebu-design-systems-lab',
  'tunog-at-tanghalan-summit',
  'manila-bay-hardware-expo',
  'escolta-creators-showcase',
];

const LEGACY_DEMO_SLUGS = [
  'eventure-devfest-live',
  'design-systems-lab',
  'signal-and-noise-summit',
  'harbor-hardware-expo',
  'autumn-creators-showcase',
];

const LEGACY_DEMO_VENUES = ['The Foundry Hall', 'Studio Kestrel', 'Pier 9 Pavilion'];

const DEMO_TICKET_CODES = {
  liveReadyToScan: 'EVT-DEMO2026',
  liveVipWalkIn: 'EVT-VIP2026A',
  waitlistLead: 'EVT-WAIT2026',
};

const NAMES = [
  ['Marco Reyes', 'marco.reyes@demo.eventure.app', 'BayanTech Labs'],
  ['Camille Bautista', 'camille.bautista@demo.eventure.app', 'Kape & Code Studio'],
  ['Paolo Mendoza', 'paolo.mendoza@demo.eventure.app', 'Tala Analytics PH'],
  ['Trisha Aquino', 'trisha.aquino@demo.eventure.app', 'Silangan Creative'],
  ['Rafael Villanueva', 'rafael.v@demo.eventure.app', 'Likha Works'],
  ['Bianca Dela Cruz', 'bianca.delacruz@demo.eventure.app', 'BGC Foundry'],
  ['Lorenzo Navarro', 'lorenzo.n@demo.eventure.app', 'Sugbo Digital'],
  ['Andrea Lim', 'andrea.lim@demo.eventure.app', 'Manila Type Collective'],
  ['Gabriel Tan', 'gabriel.tan@demo.eventure.app', 'PinoyCloud Systems'],
  ['Katrina Soriano', 'katrina.s@demo.eventure.app', 'Escolta Press'],
  ['Miguel Castro', 'miguel.castro@demo.eventure.app', 'Lakbay Logistics'],
  ['Patricia Go', 'patricia.go@demo.eventure.app', 'Hiraya Design Co.'],
  ['Joshua Ramos', 'joshua.ramos@demo.eventure.app', 'Alon Audio Labs'],
  ['Clarisse Ocampo', 'clarisse.o@demo.eventure.app', 'Silangan Creative'],
  ['Daniel Mercado', 'daniel.mercado@demo.eventure.app', 'Tala Analytics PH'],
  ['Sofia Pangilinan', 'sofia.p@demo.eventure.app', 'BayanTech Labs'],
  ['Carlo Torres', 'carlo.torres@demo.eventure.app', 'Davao Makers Guild'],
  ['Mikaela Ong', 'mikaela.ong@demo.eventure.app', 'Kape & Code Studio'],
  ['Andres Pascual', 'andres.p@demo.eventure.app', 'Maynila Labs'],
  ['Isabelle Flores', 'isabelle.flores@demo.eventure.app', 'Hiraya Design Co.'],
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
  if (existing[0]) {
    const { rows: updated } = await query(
      `update venues
          set address = $2,
              city = $3,
              capacity = $4,
              contact_name = $5,
              contact_phone = $6,
              hourly_rate_cents = $7,
              notes = $8
        where id = $1
        returning *`,
      [
        existing[0].id,
        spec.address,
        spec.city,
        spec.capacity,
        spec.contactName,
        spec.contactPhone,
        spec.rate,
        spec.notes,
      ],
    );
    return updated[0];
  }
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
  await query('delete from events where slug = any($1::text[])', [[...DEMO_SLUGS, ...LEGACY_DEMO_SLUGS]]);
  await query('delete from notifications where user_id = any($1::uuid[])', [[organizer.id, staff.id]]);
  await query(
    `delete from venues v
      where v.name = any($1::text[])
        and not exists (select 1 from events e where e.venue_id = v.id)`,
    [LEGACY_DEMO_VENUES],
  );

  const venues = {};
  const venueSpecs = [
    {
      key: 'whitespace',
      name: 'Whitespace Manila',
      address: '2314 Chino Roces Ave Ext',
      city: 'Makati, Metro Manila',
      capacity: 300,
      contactName: 'Clarissa Mendoza',
      contactPhone: '+63 917 842 1904',
      rate: 9500000,
      notes: 'Main hall + lobby lounge. Service elevator and loading bay along Chino Roces.',
    },
    {
      key: 'sugbo',
      name: 'Sugbo Design Lab',
      address: '8F Mabuhay Tower, Cebu IT Park',
      city: 'Cebu City, Cebu',
      capacity: 40,
      contactName: 'Tricia Navarro',
      contactPhone: '+63 917 318 7720',
      rate: 2800000,
      notes: 'Hands-on workshop lab with 24 studio workstations and fiber internet.',
    },
    {
      key: 'manilaBay',
      name: 'Manila Bay Pavilion',
      address: 'Seaside Blvd, Mall of Asia Complex',
      city: 'Pasay, Metro Manila',
      capacity: 750,
      contactName: 'Renata Cruz',
      contactPhone: '+63 917 609 4412',
      rate: 18500000,
      notes: 'Bayfront convention pavilion with dual rigging bays and backup genset.',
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
      title: 'Manila DevFest Live',
      slug: 'manila-devfest-live',
      summary: 'Live developer showcase, lightning demos, and hands-on architecture clinics happening right now in Makati.',
      description:
        'Doors are open! Show your QR code at the front desk for instant entry. Main stage keynotes run all afternoon with live Q&A and kapeng barako on tap.',
      category: 'conference',
      venue: venues.whitespace.id,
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
          company: 'PinoyCloud Systems',
          ticketType: 'vip',
          status: 'confirmed',
          ticketCode: DEMO_TICKET_CODES.liveReadyToScan,
          checkedIn: false,
        },
        {
          name: 'Elena Soriano',
          email: 'elena.soriano@demo.eventure.app',
          company: 'Tala Analytics PH',
          ticketType: 'speaker',
          status: 'confirmed',
          ticketCode: DEMO_TICKET_CODES.liveVipWalkIn,
          checkedIn: false,
        },
      ],
      sessions: [
        ['Doors & Kapeng Barako', new Date(liveStart.getTime()), new Date(liveStart.getTime() + 45 * 60000), 'Main Lobby', null, 220, 'Badge pickup & Batangas coffee station'],
        ['Opening keynote: Zero-friction event ops', new Date(liveStart.getTime() + 60 * 60000), new Date(liveStart.getTime() + 120 * 60000), 'Main Hall', 'Paolo Mendoza', 220, 'Check wireless lavalier 10 min early'],
        ['Realtime architecture clinic', new Date(liveStart.getTime() + 150 * 60000), new Date(liveStart.getTime() + 225 * 60000), 'Studio B', 'Trisha Aquino', 80, 'Whiteboard + HDMI adapter ready'],
        ['Hackathon finals & awards', new Date(liveStart.getTime() + 260 * 60000), new Date(liveStart.getTime() + 330 * 60000), 'Main Hall', 'Miguel Santos', 220, 'Confirm stage timer display'],
      ],
      budget: [
        ['Whitespace Manila hall hire', 'venue', 9500000, 9500000, true, 'Settled via BPI transfer'],
        ['LED wall, AV & livestream rig', 'av', 8500000, 9850000, true, 'Added backup Starlink & encoder'],
        ['Barista & lunch catering (220 pax)', 'catering', 13200000, 12400000, false, 'SOA #MNL-204 due Friday'],
        ['Door crew & directional signage', 'staffing', 4200000, 4000000, true, '4 check-in coordinators'],
      ],
      announcements: [
        {
          audience: 'confirmed',
          title: 'Doors are open — use the Chino Roces entrance',
          body: 'Have your QR code ready on your phone for 1-second express check-in.',
          kind: 'info',
          recipientCount: 184,
          emailedCount: 184,
        },
      ],
    },
    {
      title: 'Cebu Design Systems Lab',
      slug: 'cebu-design-systems-lab',
      summary: 'Intensive hands-on workshop on tokens, motion budgets, and accessible component libraries in Cebu IT Park.',
      description:
        'Small-group studio session capped at 24 seats so every attendee gets direct critique. Currently full — join the waitlist to move up automatically if a seat opens.',
      category: 'workshop',
      venue: venues.sugbo.id,
      startsAt: at(4, 10, 0),
      endsAt: at(4, 16, 30),
      capacity: 24,
      status: 'published',
      accent: 'amber',
      plan: { confirmed: 24, checkedIn: 0, waitlisted: 5 },
      specialGuests: [
        {
          name: 'Devon Alvarez',
          email: 'devon.alvarez@demo.eventure.app',
          company: 'Sugbo Digital',
          ticketType: 'general',
          status: 'waitlisted',
          ticketCode: DEMO_TICKET_CODES.waitlistLead,
          checkedIn: false,
        },
      ],
      sessions: [
        ['Token architecture & themes', at(4, 10, 0), at(4, 12, 0), 'Workroom A', 'Tricia Navarro', 24, 'Share Figma token starter kit'],
        ['Micro-interactions & motion budgets', at(4, 13, 30), at(4, 15, 30), 'Workroom A', 'Patricia Go', 24, 'Test prefers-reduced-motion live'],
      ],
      budget: [
        ['Sugbo Design Lab day booking', 'venue', 2800000, 2800000, true, null],
        ['Workshop kits & merienda catering', 'catering', 2400000, 2280000, false, 'Final headcount confirmed'],
        ['Lead facilitator honorarium', 'staffing', 3500000, 3500000, true, null],
      ],
      announcements: [],
    },
    {
      title: 'Tunog at Tanghalan Summit',
      slug: 'tunog-at-tanghalan-summit',
      summary: 'Two days on live production craft, spatial sound, and stage engineering along Manila Bay.',
      description:
        'Open for public RSVP! Six tracks, forty talks, and live audio hardware demos on the pavilion floor. Invite guests directly or browse the public directory.',
      category: 'conference',
      venue: venues.manilaBay.id,
      startsAt: at(11, 9, 0),
      endsAt: at(12, 18, 0),
      capacity: 320,
      status: 'published',
      accent: 'indigo',
      plan: { confirmed: 196, checkedIn: 0, waitlisted: 0 },
      specialGuests: [],
      sessions: [
        ['Rigging without fear', at(11, 9, 30), at(11, 10, 45), 'Main Pavilion', 'Clarissa Mendoza', 320, 'Confirm 800kg load test cert'],
        ['Mixing for rooms you cannot see', at(11, 11, 30), at(11, 12, 45), 'Bay 2', 'Joshua Ramos', 120, null],
        ['Closing panel: what we owe the audience', at(12, 16, 0), at(12, 17, 15), 'Main Pavilion', 'Andrea Lim', 320, '4 handheld mics'],
      ],
      budget: [
        ['Manila Bay Pavilion two-day rental', 'venue', 37000000, 37000000, true, null],
        ['Line array PA & backline hire', 'av', 16500000, 21000000, true, 'Upgraded line array — over estimate'],
        ['Catering, 320 pax (2 days)', 'catering', 28800000, 27200000, false, '50% down payment pending'],
        ['Print, lanyards & wayfinding', 'marketing', 4800000, 4350000, true, null],
      ],
      announcements: [
        {
          audience: 'confirmed',
          title: 'Full schedule & pavilion map now live',
          body: 'Check the invitation page to download the calendar file and preview all sessions.',
          kind: 'success',
          recipientCount: 196,
          emailedCount: 196,
        },
      ],
    },
    {
      title: 'Manila Bay Hardware Expo',
      slug: 'manila-bay-hardware-expo',
      summary: 'Bayfront trade floor for Philippine hardware makers, IoT builders, and university robotics teams.',
      description: 'Currently in planning draft. Publish when exhibitor booths and venue pencil booking are finalized.',
      category: 'expo',
      venue: venues.manilaBay.id,
      startsAt: at(28, 10, 0),
      endsAt: at(29, 18, 0),
      capacity: 500,
      status: 'draft',
      accent: 'teal',
      plan: { confirmed: 0, checkedIn: 0, waitlisted: 0 },
      specialGuests: [],
      sessions: [
        ['Exhibitor ingress & safety check', at(28, 8, 0), at(28, 9, 30), 'Loading Bay', null, 80, 'Confirm cargo elevator schedule'],
      ],
      budget: [
        ['Venue pencil booking deposit', 'venue', 15000000, 5000000, false, 'Hold expires in 14 days'],
        ['Booth power & genset distribution', 'logistics', 9500000, 0, false, 'Awaiting vendor quotation'],
      ],
      announcements: [],
    },
    {
      title: 'Escolta Creators Showcase',
      slug: 'escolta-creators-showcase',
      summary: 'Evening exhibition of independent Filipino type, risograph zines, and interactive installations.',
      description: 'Completed showcase kept on file for historical turnout and budget benchmarks.',
      category: 'festival',
      venue: venues.whitespace.id,
      startsAt: at(-18, 17, 0),
      endsAt: at(-18, 22, 0),
      capacity: 180,
      status: 'completed',
      accent: 'slate',
      plan: { confirmed: 164, checkedIn: 151, waitlisted: 0 },
      specialGuests: [],
      sessions: [
        ['Exhibition doors', at(-18, 17, 0), at(-18, 18, 0), 'Main Hall', null, 180, null],
        ['Artist lightning talks', at(-18, 19, 0), at(-18, 20, 30), 'Main Hall', 'Katrina Soriano', 180, null],
      ],
      budget: [
        ['Venue rental', 'venue', 6500000, 6500000, true, null],
        ['Merienda & craft drinks bar', 'catering', 5800000, 5450000, true, null],
        ['Lighting & exhibition signage', 'marketing', 2800000, 2650000, true, null],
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
       ($1, $2, 'Manila DevFest Live is underway', '128 of 184 confirmed guests have already checked in at Whitespace Manila.', 'success', now() - interval '12 minutes'),
       ($1, $3, 'Cebu Design Systems Lab is full (6 waitlisted)', '24/24 seats taken. Raise capacity or duplicate the workshop to capture waitlist demand.', 'warning', now() - interval '48 minutes'),
       ($1, $4, 'Tunog at Tanghalan AV spend over plan', 'Line array PA & backline hire landed ₱45,000 over initial estimate.', 'alert', now() - interval '3 hours'),
       ($1, $5, 'Manila Bay Hardware Expo is still a draft', 'Publish the event to open public RSVPs and share the invite QR.', 'info', now() - interval '6 hours')`,
    [
      organizer.id,
      createdEvents['manila-devfest-live'].id,
      createdEvents['cebu-design-systems-lab'].id,
      createdEvents['tunog-at-tanghalan-summit'].id,
      createdEvents['manila-bay-hardware-expo'].id,
    ],
  );

  console.log('\nPhilippine demo workspace ready! (Your existing personal accounts & custom events were preserved.)\n');
  console.log(`  Organizer (admin): ${DEMO_ADMIN.email} / ${DEMO_ADMIN.password}`);
  console.log(`  Door Crew (staff): ${DEMO_STAFF.email} / ${DEMO_STAFF.password}`);
  console.log(`  Ready-to-scan live ticket: ${DEMO_TICKET_CODES.liveReadyToScan} (Jordan Reyes — VIP)`);
  console.log(`  Second live ticket:        ${DEMO_TICKET_CODES.liveVipWalkIn} (Elena Soriano — Speaker)`);
  console.log(`  Waitlisted ticket:         ${DEMO_TICKET_CODES.waitlistLead} (Devon Alvarez — Cebu Design Systems Lab)`);
  console.log('\nRun `npm run seed:demo` anytime before your presentation to reset demo dates & tickets.\n');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
