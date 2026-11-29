export type DataVendorId = 'ftcscout' | 'first' | 'toa' | 'custom';
export type MediaVendorId = 'youtube' | 'toa';
export type LlmVendorId = 'anthropic' | 'openai' | 'openrouter' | 'gemini';
export type VendorId = DataVendorId | 'youtube' | LlmVendorId;

export type ProxyMode = 'backend' | 'auto' | 'direct' | 'custom';
export type ScanScope = 'event' | 'region' | 'team-list';
export type AutoRefreshIntervalMinutes = 0 | 3 | 4 | 5;

export interface VendorConfig {
  id: VendorId;
  enabled: boolean;
  apiKey?: string;
  username?: string; // FIRST API Basic Auth username
  model?: string;
  baseUrl?: string;
  proxyMode: ProxyMode;
  customProxyUrl?: string;
}

export interface VendorVault {
  ourTeamNumber: number;
  scoutName?: string;
  season: number;
  eventCode: string;
  scanScope: ScanScope;
  targetRegion: string;
  customTeamList: string;
  scanTeamLimit: number | null;
  autoRefreshMinutes?: AutoRefreshIntervalMinutes;
  globalProxyUrl?: string;
  activeLlmVendor: LlmVendorId;
  vendors: Record<VendorId, VendorConfig>;
}

export interface TeamStats {
  totalOpr: number | null;
  autoOpr: number | null;
  teleopOpr: number | null;
  endgameOpr: number | null;
  npOpr: number | null;
  avgScore: number | null;
  stdDev: number | null;
  winRate: number | null;
  avgPenaltiesCommitted: number | null;
  matchesPlayed: number;
  eventRank: number | null;
  officialRankingScore?: number | null;
  wins: number;
  losses: number;
  ties: number;
}

export interface VendorTeamSlice {
  vendor: VendorId;
  fetchedAt: string;
  name?: string;
  location?: string;
  rookieYear?: number;
  stats: Partial<TeamStats>;
}

export interface ConflictWarning {
  id: string;
  field: string;
  severity: 'info' | 'warning';
  message: string;
  values: Record<string, string | number>;
}

export interface PitNote {
  text: string;
  drivetrain: 'unknown' | 'mecanum' | 'swerve' | 'tank' | 'other';
  autoCapable: boolean;
  endgameCapable: boolean;
  tags: string[];
  author?: string;
  updatedAt: string;
}

export interface PitNoteRevision extends PitNote {
  id: number;
  teamNumber: number;
}

export interface MediaItem {
  id: string;
  type: 'video' | 'image' | 'link';
  title: string;
  url: string;
  thumbnailUrl?: string;
  source: VendorId;
}

export interface PriorEventSummary {
  eventCode: string;
  eventName: string;
  date?: string;
  rank?: number | null;
  totalOpr?: number | null;
  autoOpr?: number | null;
  teleopOpr?: number | null;
  endgameOpr?: number | null;
  source: VendorId;
}

export interface TeamAwardSummary {
  season: number;
  eventCode: string;
  type: string;
  placement: number;
}

export interface TeamSeasonRecord {
  season: number;
  totalOpr?: number | null;
  totalRank?: number | null;
  autoOpr?: number | null;
  teleopOpr?: number | null;
  endgameOpr?: number | null;
  events: Array<{
    eventCode: string;
    eventName: string;
    type?: string;
    start?: string;
    location?: string;
    rank?: number | null;
    wins?: number | null;
    losses?: number | null;
    ties?: number | null;
    matchesPlayed?: number | null;
    eventOpr?: number | null;
    avgScore?: number | null;
  }>;
  awards: TeamAwardSummary[];
}

export interface TeamCareerHistory {
  teamNumber: number;
  name: string;
  schoolName?: string;
  location?: string;
  website?: string;
  rookieYear: number | null;
  activeSeasons: number[];
  seasons: TeamSeasonRecord[];
  totalAwards: number;
  fetchedAt: string;
}

export type PicklistStatus = 'available' | 'shortlisted' | 'picked' | 'dnp';
export type ScoutingStatsMode = 'blended' | 'matches';

export interface TeamMatchAggregates {
  matchesPlayed: number;
  wins: number;
  losses: number;
  ties: number;
  winRate: number | null;
  opr: number | null;
  dpr: number | null;
  ccwm: number | null;
  autoOpr: number | null;
  teleopOpr: number | null;
  endgameOpr: number | null;
  npOpr: number | null;
  avgScore: number | null;
  avgAuto: number | null;
  avgTeleop: number | null;
  avgEndgame: number | null;
  maxScore: number | null;
  minScore: number | null;
  stdDev: number | null;
  avgFoulsCommitted: number | null;
  recentTrend: number | null;
}

export interface EventMatchSummary {
  totalMatches: number;
  playedMatches: number;
  upcomingMatches: number;
  qualCount: number;
  playoffCount: number;
  avgWinningScore: number | null;
  avgCombinedScore: number | null;
  avgAutoScore: number | null;
  avgTeleopScore: number | null;
  avgEndgameScore: number | null;
  avgPenaltyPerMatch: number | null;
  redWins: number;
  blueWins: number;
  ties: number;
  highScoreMatch: {
    matchKey: string;
    label: string;
    score: number;
    alliance: 'red' | 'blue';
    teams: number[];
  } | null;
}

export interface TeamRpSummary {
  qualMatchesPlayed: number;
  matchResultRp: number;
  swarmRp: number;
  pollinator1Rp: number;
  pollinator2Rp: number;
  bonusRp: number;
  totalRp: number;
  avgRp: number | null;
  officialRankingScore: number | null;
  avgHiveTips: number | null;
  scoutedQualCount: number;
}

export interface TeamMatchScoutingEntry {
  teamNumber: number;
  alliance: 'red' | 'blue';
  autoLeave: boolean;
  autoHiveTips: number;
  autoPark: boolean;
  teleopHiveTips: number;
  flowerPollenScored: number;
  flowerNectarPlaced: number;
  gardenElements: number;
  endgamePark: boolean;
  intakeSpeed: 'fast' | 'avg' | 'slow';
  launcherAccuracy: 'high' | 'med' | 'low' | 'none';
  defenseRating: 0 | 1 | 2 | 3;
  minorFouls: number;
  majorFouls: number;
  disabledOrBrownout: boolean;
  notes: string;
}

export interface MatchScoutingObservation {
  matchKey: string;
  redHiveTips: number;
  blueHiveTips: number;
  redOwnedFlowers: number;
  blueOwnedFlowers: number;
  redBottomNectarBonus: number;
  blueBottomNectarBonus: number;
  redCellRemaining: number;
  blueCellRemaining: number;
  redGardenElements: number;
  blueGardenElements: number;
  redSwarmRp: boolean;
  blueSwarmRp: boolean;
  redPollinator1Rp: boolean;
  bluePollinator1Rp: boolean;
  redPollinator2Rp: boolean;
  bluePollinator2Rp: boolean;
  teamEntries: Record<number, TeamMatchScoutingEntry>;
  matchNotes: string;
  author?: string;
  updatedAt: string;
}

export interface CanonicalTeam {
  teamNumber: number;
  name: string;
  location: string;
  rookieYear: number | null;
  stats: TeamStats;
  matchAggregates?: TeamMatchAggregates;
  rpSummary?: TeamRpSummary;
  priorEvents: PriorEventSummary[];
  media: MediaItem[];
  pitNotes: PitNote;
  picklistStatus: PicklistStatus;
  picklistManualBoost: number;
  provenance: Partial<Record<VendorId, VendorTeamSlice>>;
  conflicts: ConflictWarning[];
}

export type TournamentLevel = 'QUALIFICATION' | 'SEMIFINAL' | 'FINAL' | 'OTHER';

export interface MatchDetailCategory {
  phase: 'auto' | 'teleop' | 'endgame' | 'rp' | 'penalty';
  label: string;
  points?: number;
  detail?: string;
}

export interface AllianceMatchDetail {
  season?: number;
  autoLeavePoints?: number;
  autoLeave1?: boolean | number | string;
  autoLeave2?: boolean | number | string;
  autoParkPoints?: number;
  autoPark1?: boolean | number | string;
  autoPark2?: boolean | number | string;
  dcParkPoints?: number;
  dcPark1?: boolean | number | string;
  dcPark2?: boolean | number | string;
  minorsCommitted?: number;
  majorsCommitted?: number;
  minorsByOpp?: number;
  majorsByOpp?: number;
  penaltyPointsCommitted?: number;
  penaltyPointsByOpp?: number;
  totalPointsNp?: number;
  bonusRp?: {
    movement?: boolean;
    goal?: boolean;
    pattern?: boolean;
    swarm?: boolean;
    pollinator1?: boolean;
    pollinator2?: boolean;
  };
  hiveTips?: number;
  autoHiveTips?: number;
  dcHiveTips?: number;
  autoHivePoints?: number;
  dcHivePoints?: number;
  dcFlowerPoints?: number;
  dcGardenPoints?: number;
  categories: MatchDetailCategory[];
}

export interface MatchScoreBreakdown {
  redTotal: number;
  blueTotal: number;
  redAuto?: number;
  blueAuto?: number;
  redTeleop?: number;
  blueTeleop?: number;
  redEndgame?: number;
  blueEndgame?: number;
  redFoul?: number;
  blueFoul?: number;
  redDetail?: AllianceMatchDetail;
  blueDetail?: AllianceMatchDetail;
}

export interface CanonicalMatch {
  matchKey: string;
  label: string;
  tournamentLevel: TournamentLevel;
  matchNumber: number;
  series: number;
  scheduledTime?: string;
  played: boolean;
  red: number[];
  blue: number[];
  scores?: MatchScoreBreakdown;
  sources: VendorId[];
  conflicts: ConflictWarning[];
}

export interface EventMeta {
  season: number;
  eventCode: string;
  name: string;
  city?: string;
  state?: string;
  country?: string;
  startDate?: string;
  endDate?: string;
  ongoing?: boolean;
  finished?: boolean;
  liveAuthority?: 'first' | 'blended';
  sources: VendorId[];
}

export interface AiBrief {
  id: string;
  kind: 'match' | 'picklist' | 'report';
  targetKey: string;
  vendor: LlmVendorId;
  model: string;
  content: string;
  createdAt: string;
}

export interface QaMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  engine: 'llm' | 'local';
  vendor?: LlmVendorId;
  model?: string;
  referencedTeams: number[];
  createdAt: string;
}

export interface BatchRunLog {
  id: string;
  mode: 'full' | 'live-refresh';
  startedAt: string;
  finishedAt: string;
  vendorsAttempted: VendorId[];
  vendorsSucceeded: VendorId[];
  warnings: string[];
  teamsCount: number;
  matchesCount: number;
  cacheHits: number;
}

export interface ScoutSnapshot {
  id: string; // `${season}:${eventCode}`
  season: number;
  eventCode: string;
  ourTeamNumber: number;
  eventMeta: EventMeta;
  teams: CanonicalTeam[];
  matches: CanonicalMatch[];
  aiBriefs: Record<string, AiBrief>;
  qaHistory?: QaMessage[];
  matchObservations?: Record<string, MatchScoutingObservation>;
  runLogs: BatchRunLog[];
  createdAt: string;
  updatedAt: string;
}

export interface VendorMatchInput {
  matchKey: string;
  label?: string;
  tournamentLevel: TournamentLevel;
  matchNumber: number;
  series?: number;
  scheduledTime?: string;
  played: boolean;
  red: number[];
  blue: number[];
  scores?: MatchScoreBreakdown;
}

export interface VendorTeamInput {
  teamNumber: number;
  name?: string;
  location?: string;
  rookieYear?: number;
  stats?: Partial<TeamStats>;
  priorEvents?: PriorEventSummary[];
  media?: MediaItem[];
  pitNotes?: Partial<PitNote>;
}

export interface VendorEventPayload {
  vendor: VendorId;
  fetchedAt: string;
  eventMeta?: Partial<EventMeta>;
  teams: VendorTeamInput[];
  matches: VendorMatchInput[];
  warnings?: string[];
}

export interface PicklistWeights {
  total: number;
  auto: number;
  teleop: number;
  endgame: number;
  consistency: number;
  complementarity: number;
}

export type PicklistPreset =
  | 'balanced'
  | 'carry-endgame'
  | 'auto-specialist'
  | 'pure-complementarity';
