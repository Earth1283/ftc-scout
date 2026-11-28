import { reconcileEventData } from '../core/reconciler';
import type {
  MediaItem,
  PriorEventSummary,
  ScoutSnapshot,
  VendorEventPayload,
  VendorMatchInput,
  VendorTeamInput,
} from '../core/types';

interface DemoTeamSeed {
  num: number;
  name: string;
  city: string;
  rookie: number;
  auto: number | null;
  tele: number | null;
  end: number | null;
  rank: number;
  priorCount: number;
  drivetrain: 'mecanum' | 'swerve' | 'tank' | 'unknown';
  note: string;
  tags: string[];
}

const DEMO_TEAMS: DemoTeamSeed[] = [
  { num: 18422, name: 'Iron Foundry', city: 'San Jose, CA', rookie: 2020, auto: 28, tele: 78, end: 12, rank: 5, priorCount: 2, drivetrain: 'mecanum', note: 'Fast 5-sample TeleOp cycle; climb mechanism still tuning (15pt park most matches).', tags: ['Fast Cycle', 'Needs Endgame Partner'] },
  { num: 11115, name: 'Gluten Free', city: 'Bedford, NH', rookie: 2016, auto: 42, tele: 92, end: 36, rank: 1, priorCount: 3, drivetrain: 'swerve', note: 'Consistent 4-specimen auto + level 3 ascent under 8s.', tags: ['Level-3 Ascent', '4-Spec Auto'] },
  { num: 16405, name: 'Apex Robotics', city: 'Fremont, CA', rookie: 2019, auto: 35, tele: 84, end: 32, rank: 2, priorCount: 2, drivetrain: 'mecanum', note: 'Strong Endgame hang and clean right-lane auto.', tags: ['Level-3 Ascent', 'Right Auto'] },
  { num: 14320, name: 'The Antidote', city: 'Palo Alto, CA', rookie: 2018, auto: 34, tele: 79, end: 30, rank: 3, priorCount: 2, drivetrain: 'mecanum', note: 'Zero-foul defensive awareness; high-reliability intake.', tags: ['Reliable', 'Clean Driver'] },
  { num: 19901, name: 'Vector Works', city: 'Cupertino, CA', rookie: 2021, auto: 24, tele: 71, end: 35, rank: 4, priorCount: 2, drivetrain: 'mecanum', note: 'Endgame specialist — locks level-3 hang every match in 6 seconds.', tags: ['Endgame Carry'] },
  { num: 12808, name: 'RevAmped', city: 'Portland, OR', rookie: 2017, auto: 38, tele: 74, end: 22, rank: 6, priorCount: 2, drivetrain: 'mecanum', note: 'Dual-lane auto capable; flexible partner.', tags: ['Dual Auto'] },
  { num: 20412, name: 'Cobalt Dynamics', city: 'Sunnyvale, CA', rookie: 2021, auto: 22, tele: 68, end: 34, rank: 7, priorCount: 2, drivetrain: 'mecanum', note: 'Great secondary Endgame partner; steady TeleOp feeder.', tags: ['Endgame Carry', 'Feeder'] },
  { num: 15151, name: 'Gearhounds', city: 'Sacramento, CA', rookie: 2018, auto: 30, tele: 66, end: 26, rank: 8, priorCount: 2, drivetrain: 'mecanum', note: 'Solid all-around mid-seed; occasional brownout in Q matches.', tags: ['Check Battery'] },
  { num: 17703, name: 'Silicon Sparks', city: 'Santa Clara, CA', rookie: 2020, auto: 32, tele: 64, end: 20, rank: 9, priorCount: 2, drivetrain: 'mecanum', note: 'Strong Auto sample grabber; modest Endgame.', tags: ['Auto Specialist'] },
  { num: 21889, name: 'Kinetic Pulse', city: 'Oakland, CA', rookie: 2022, auto: 18, tele: 62, end: 31, rank: 10, priorCount: 1, drivetrain: 'mecanum', note: 'Upgraded climber since League Meet 2.', tags: ['Endgame Carry'] },
  { num: 13201, name: 'Bionic Bears', city: 'Berkeley, CA', rookie: 2017, auto: 25, tele: 60, end: 24, rank: 11, priorCount: 2, drivetrain: 'mecanum', note: '', tags: [] },
  { num: 22540, name: 'Redwood Guild', city: 'Marin, CA', rookie: 2022, auto: 27, tele: 58, end: 18, rank: 12, priorCount: 1, drivetrain: 'mecanum', note: '', tags: [] },
  { num: 16890, name: 'Torque Wrench', city: 'Walnut Creek, CA', rookie: 2019, auto: 20, tele: 55, end: 25, rank: 13, priorCount: 2, drivetrain: 'tank', note: 'Heavy tank pushbot + reliable park.', tags: ['Defense'] },
  { num: 23104, name: 'Nova Circuit', city: 'Los Altos, CA', rookie: 2023, auto: 16, tele: 52, end: 28, rank: 14, priorCount: 1, drivetrain: 'mecanum', note: '', tags: [] },
  { num: 18007, name: 'Alloy Collective', city: 'San Mateo, CA', rookie: 2020, auto: 21, tele: 49, end: 19, rank: 15, priorCount: 1, drivetrain: 'mecanum', note: '', tags: [] },
  { num: 24912, name: 'Delta Mechanism', city: 'Davis, CA', rookie: 2024, auto: 14, tele: 47, end: 20, rank: 16, priorCount: 1, drivetrain: 'mecanum', note: '', tags: [] },
  { num: 15994, name: 'Bayou Bots', city: 'Napa, CA', rookie: 2019, auto: 15, tele: 44, end: 16, rank: 17, priorCount: 1, drivetrain: 'mecanum', note: '', tags: [] },
  { num: 21033, name: 'Prism Drive', city: 'San Ramon, CA', rookie: 2022, auto: 12, tele: 41, end: 15, rank: 18, priorCount: 1, drivetrain: 'mecanum', note: '', tags: [] },
  { num: 19402, name: 'Vortex Crew', city: 'Pleasanton, CA', rookie: 2021, auto: 11, tele: 38, end: 14, rank: 19, priorCount: 1, drivetrain: 'tank', note: '', tags: [] },
  { num: 22990, name: 'Quartz Robotics', city: 'Mountain View, CA', rookie: 2023, auto: 10, tele: 36, end: 12, rank: 20, priorCount: 1, drivetrain: 'mecanum', note: '', tags: [] },
  { num: 25410, name: 'Solstice Rookies', city: 'Stockton, CA', rookie: 2025, auto: null, tele: null, end: null, rank: 21, priorCount: 0, drivetrain: 'unknown', note: '', tags: [] },
  { num: 26118, name: 'Turing Forge', city: 'Fresno, CA', rookie: 2025, auto: null, tele: null, end: null, rank: 22, priorCount: 0, drivetrain: 'unknown', note: '', tags: [] },
  { num: 25884, name: 'Caldera Bots', city: 'Reno, NV', rookie: 2024, auto: null, tele: null, end: null, rank: 23, priorCount: 0, drivetrain: 'unknown', note: '', tags: [] },
  { num: 17099, name: 'Helios Prime', city: 'Monterey, CA', rookie: 2020, auto: 18, tele: 34, end: 10, rank: 24, priorCount: 1, drivetrain: 'mecanum', note: '', tags: [] },
];

export function createDemoSnapshot(): ScoutSnapshot {
  const now = new Date().toISOString();

  const ftcscoutTeams: VendorTeamInput[] = DEMO_TEAMS.map((t) => {
    const hasStats = t.auto !== null && t.tele !== null && t.end !== null;
    const total = hasStats ? t.auto! + t.tele! + t.end! : undefined;
    const priorEvents: PriorEventSummary[] = [];
    for (let i = 0; i < t.priorCount; i++) {
      priorEvents.push({
        eventCode: i === 0 ? 'USCANORLM2' : 'USCANORLM1',
        eventName: i === 0 ? 'NorCal League Meet #2' : 'NorCal League Meet #1',
        date: i === 0 ? '2025-11-12' : '2025-10-26',
        rank: Math.min(24, t.rank + i),
        totalOpr: total ? Math.max(20, total - i * 8) : null,
        autoOpr: t.auto,
        teleopOpr: t.tele,
        endgameOpr: t.end,
        source: 'ftcscout',
      });
    }

    return {
      teamNumber: t.num,
      name: t.name,
      location: t.city,
      rookieYear: t.rookie,
      stats: hasStats
        ? {
            totalOpr: total,
            autoOpr: t.auto!,
            teleopOpr: t.tele!,
            endgameOpr: t.end!,
            npOpr: Math.round(total! * 0.94),
            eventRank: t.rank,
          }
        : { eventRank: t.rank },
      priorEvents,
      pitNotes: t.note
        ? {
            text: t.note,
            drivetrain: t.drivetrain,
            autoCapable: (t.auto ?? 0) >= 15,
            endgameCapable: (t.end ?? 0) >= 24,
            tags: t.tags,
            updatedAt: now,
          }
        : undefined,
    };
  });

  const firstTeams: VendorTeamInput[] = DEMO_TEAMS.map((t, idx) => ({
    teamNumber: t.num,
    name: t.name,
    location: t.city,
    rookieYear: t.rookie,
    stats: {
      eventRank: t.rank,
      wins: t.priorCount > 0 ? Math.max(1, 5 - Math.floor(idx / 5)) : 0,
      losses: t.priorCount > 0 ? Math.floor(idx / 5) : 0,
      ties: 0,
    },
  }));

  const toaTeams: VendorTeamInput[] = DEMO_TEAMS.slice(0, 12).map((t) => {
    const baseTotal =
      t.auto !== null ? t.auto + t.tele! + t.end! : undefined;
    // Introduce one realistic cross-vendor OPR divergence on team 15151
    const toaOpr =
      t.num === 15151 && baseTotal ? baseTotal - 26 : baseTotal;
    const media: MediaItem[] =
      t.num <= 20000
        ? [
            {
              id: `toa-vid-${t.num}`,
              type: 'video',
              title: `${t.name} (#${t.num}) Robot Reveal`,
              url: `https://www.youtube.com/results?search_query=FTC+${t.num}+2025+robot`,
              source: 'toa',
            },
          ]
        : [];
    return {
      teamNumber: t.num,
      stats: toaOpr !== undefined ? { totalOpr: toaOpr } : undefined,
      media,
    };
  });

  // Build 28 qualification matches (20 played, 8 upcoming, with 18422 in 6 matches)
  const ftcMatches: VendorMatchInput[] = [];
  const firstMatches: VendorMatchInput[] = [];

  const featuredLineups: Array<{ r: [number, number]; b: [number, number] }> = [
    { r: [18422, 19901], b: [11115, 16890] },
    { r: [16405, 17703], b: [18422, 20412] },
    { r: [18422, 14320], b: [12808, 25410] },
    { r: [21889, 15151], b: [18422, 16405] },
    { r: [18422, 12808], b: [14320, 19901] },
    { r: [26118, 11115], b: [18422, 21889] },
  ];

  const teamSeedMap = new Map(DEMO_TEAMS.map((t) => [t.num, t]));
  const calcAlliancePhases = (teamNums: number[], matchIdx: number, salt: number) => {
    let auto = 0;
    let teleop = 0;
    let endgame = 0;
    for (const num of teamNums) {
      const seed = teamSeedMap.get(num);
      auto += seed?.auto ?? 12;
      teleop += seed?.tele ?? 34;
      endgame += seed?.end ?? 10;
    }
    const jitterAuto = ((matchIdx * 5 + salt * 3) % 7) - 3;
    const jitterTele = ((matchIdx * 11 + salt * 7) % 13) - 6;
    const jitterEnd = ((matchIdx * 3 + salt * 5) % 7) - 3;
    const finalAuto = Math.max(0, auto + jitterAuto);
    const finalTele = Math.max(0, teleop + jitterTele);
    const finalEnd = Math.max(0, endgame + jitterEnd);
    return { finalAuto, finalTele, finalEnd };
  };

  for (let i = 1; i <= 28; i++) {
    const matchKey = `QUALIFICATION:1:${i}`;
    let red: number[];
    let blue: number[];
    if (i <= featuredLineups.length * 4 && i % 4 === 1) {
      const f = featuredLineups[Math.floor(i / 4)];
      red = f.r;
      blue = f.b;
    } else {
      const a = DEMO_TEAMS[(i * 3) % DEMO_TEAMS.length].num;
      const b = DEMO_TEAMS[(i * 3 + 5) % DEMO_TEAMS.length].num;
      const c = DEMO_TEAMS[(i * 3 + 11) % DEMO_TEAMS.length].num;
      const d = DEMO_TEAMS[(i * 3 + 17) % DEMO_TEAMS.length].num;
      red = [a, b];
      blue = [c, d];
    }

    const played = i <= 20;
    const redPhases = calcAlliancePhases(red, i, 1);
    const bluePhases = calcAlliancePhases(blue, i, 2);
    const redAwardedFoul = i % 7 === 0 ? 15 : 0;
    const blueAwardedFoul = i % 5 === 0 ? 10 : 0;
    const redScore =
      redPhases.finalAuto + redPhases.finalTele + redPhases.finalEnd + redAwardedFoul;
    const blueScore =
      bluePhases.finalAuto + bluePhases.finalTele + bluePhases.finalEnd + blueAwardedFoul;

    const baseMatch: VendorMatchInput = {
      matchKey,
      label: `Q-${i}`,
      tournamentLevel: 'QUALIFICATION',
      matchNumber: i,
      series: 1,
      scheduledTime: `2025-11-29T${String(9 + Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}:00`,
      played,
      red,
      blue,
      scores: played
        ? {
            redTotal: redScore,
            blueTotal: blueScore,
            redAuto: redPhases.finalAuto,
            blueAuto: bluePhases.finalAuto,
            redTeleop: redPhases.finalTele,
            blueTeleop: bluePhases.finalTele,
            redEndgame: redPhases.finalEnd,
            blueEndgame: bluePhases.finalEnd,
            redFoul: redAwardedFoul,
            blueFoul: blueAwardedFoul,
          }
        : undefined,
    };

    ftcMatches.push(baseMatch);

    // Introduce 1 match score discrepancy between FIRST and FTCScout on Q-5
    if (i === 5 && baseMatch.scores) {
      firstMatches.push({
        ...baseMatch,
        scores: {
          ...baseMatch.scores,
          redTotal: baseMatch.scores.redTotal + 10,
        },
      });
    } else {
      firstMatches.push(baseMatch);
    }
  }

  const playoffSeeds: Array<{
    key: string;
    label: string;
    level: 'SEMIFINAL' | 'FINAL';
    series: number;
    num: number;
    played: boolean;
    time: string;
    red: [number, number];
    blue: [number, number];
  }> = [
    {
      key: 'SEMIFINAL:1:1',
      label: 'SF-1.1',
      level: 'SEMIFINAL',
      series: 1,
      num: 1,
      played: true,
      time: '2025-11-29T14:15:00',
      red: [11115, 19901],
      blue: [18422, 15151],
    },
    {
      key: 'SEMIFINAL:2:1',
      label: 'SF-2.1',
      level: 'SEMIFINAL',
      series: 2,
      num: 1,
      played: true,
      time: '2025-11-29T14:28:00',
      red: [16405, 12808],
      blue: [14320, 20412],
    },
    {
      key: 'FINAL:1:1',
      label: 'F-1',
      level: 'FINAL',
      series: 1,
      num: 1,
      played: true,
      time: '2025-11-29T14:50:00',
      red: [11115, 19901],
      blue: [16405, 12808],
    },
    {
      key: 'FINAL:1:2',
      label: 'F-2',
      level: 'FINAL',
      series: 1,
      num: 2,
      played: false,
      time: '2025-11-29T15:05:00',
      red: [11115, 19901],
      blue: [16405, 12808],
    },
  ];

  playoffSeeds.forEach((ps, idx) => {
    const redP = calcAlliancePhases(ps.red, 30 + idx, 3);
    const blueP = calcAlliancePhases(ps.blue, 30 + idx, 4);
    const pm: VendorMatchInput = {
      matchKey: ps.key,
      label: ps.label,
      tournamentLevel: ps.level,
      matchNumber: ps.num,
      series: ps.series,
      scheduledTime: ps.time,
      played: ps.played,
      red: ps.red,
      blue: ps.blue,
      scores: ps.played
        ? {
            redTotal: redP.finalAuto + redP.finalTele + redP.finalEnd,
            blueTotal: blueP.finalAuto + blueP.finalTele + blueP.finalEnd,
            redAuto: redP.finalAuto,
            blueAuto: blueP.finalAuto,
            redTeleop: redP.finalTele,
            blueTeleop: blueP.finalTele,
            redEndgame: redP.finalEnd,
            blueEndgame: blueP.finalEnd,
            redFoul: 0,
            blueFoul: 0,
          }
        : undefined,
    };
    ftcMatches.push(pm);
    firstMatches.push(pm);
  });

  const payloads: VendorEventPayload[] = [
    {
      vendor: 'ftcscout',
      fetchedAt: now,
      eventMeta: {
        season: 2025,
        eventCode: 'USCA-DEMO',
        name: 'NorCal Bay Area Regional Qualifier (Demo)',
        city: 'San Jose',
        state: 'CA',
        country: 'USA',
        startDate: '2025-11-29',
        endDate: '2025-11-29',
      },
      teams: ftcscoutTeams,
      matches: ftcMatches,
    },
    {
      vendor: 'first',
      fetchedAt: now,
      teams: firstTeams,
      matches: firstMatches,
    },
    {
      vendor: 'toa',
      fetchedAt: now,
      teams: toaTeams,
      matches: [],
    },
  ];

  const snapshot = reconcileEventData({
    season: 2025,
    eventCode: 'USCA-DEMO',
    ourTeamNumber: 18422,
    payloads,
  });

  snapshot.runLogs.push({
    id: 'demo-seed',
    mode: 'full',
    startedAt: now,
    finishedAt: now,
    vendorsAttempted: ['ftcscout', 'first', 'toa'],
    vendorsSucceeded: ['ftcscout', 'first', 'toa'],
    warnings: [],
    teamsCount: snapshot.teams.length,
    matchesCount: snapshot.matches.length,
    cacheHits: 0,
  });

  return snapshot;
}
