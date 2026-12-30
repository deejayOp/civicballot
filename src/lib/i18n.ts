import type { LanguageCode } from '../types/election';

type Dictionary = {
  appName: string;
  nav: {
    dashboard: string;
    organizations: string;
    elections: string;
    voting: string;
    results: string;
    voters: string;
    users: string;
    reports: string;
    hub: string;
    security: string;
    settings: string;
    profile: string;
  };
  actions: {
    signIn: string;
    signOut: string;
    castBallot: string;
    reviewBallot: string;
    submitVote: string;
    cancel: string;
    save: string;
    create: string;
    exportPdf: string;
    exportExcel: string;
    exportCsv: string;
    importCsv: string;
    print: string;
    analyzeWithAi: string;
    initializeSample: string;
  };
  labels: {
    totalUsers: string;
    totalOrganizations: string;
    activeElections: string;
    totalCandidates: string;
    totalVoters: string;
    totalVotes: string;
    turnout: string;
    liveTally: string;
    winner: string;
    anonymousNotice: string;
    searchPlaceholder: string;
    allOrganizations: string;
    maintenanceBanner: string;
  };
};

export const TRANSLATIONS: Record<LanguageCode, Dictionary> = {
  en: {
    appName: 'CivicBallot',
    nav: {
      dashboard: 'Dashboard',
      organizations: 'Organizations',
      elections: 'Elections & Ballots',
      voting: 'Online Voting',
      results: 'Live Results',
      voters: 'Voter Registry',
      users: 'User Roles',
      reports: 'Reports',
      hub: 'Debates & News',
      security: 'Audit & Security',
      settings: 'System Settings',
      profile: 'My Profile',
    },
    actions: {
      signIn: 'Sign In',
      signOut: 'Sign Out',
      castBallot: 'Cast Official Ballot',
      reviewBallot: 'Review Selections',
      submitVote: 'Confirm & Submit Vote',
      cancel: 'Cancel',
      save: 'Save Changes',
      create: 'Create',
      exportPdf: 'Export PDF',
      exportExcel: 'Export Excel',
      exportCsv: 'Export CSV',
      importCsv: 'Import CSV',
      print: 'Print',
      analyzeWithAi: 'Generate AI Analysis',
      initializeSample: 'Load Sample Civic Elections',
    },
    labels: {
      totalUsers: 'Total Users',
      totalOrganizations: 'Total Organizations',
      activeElections: 'Active Elections',
      totalCandidates: 'Total Candidates',
      totalVoters: 'Registered Voters',
      totalVotes: 'Total Ballots Cast',
      turnout: 'Voter Turnout',
      liveTally: 'Real-Time Vote Tally',
      winner: 'Projected Winner',
      anonymousNotice: 'Your ballot choices are encrypted and stored separately from your voter identity.',
      searchPlaceholder: 'Search elections, candidates, voters, organizations...',
      allOrganizations: 'All Organizations',
      maintenanceBanner: 'Maintenance Mode Active — Voter portals are paused while administrators retain access.',
    },
  },
  ceb: {
    appName: 'CivicBallot',
    nav: {
      dashboard: 'Dashboard',
      organizations: 'Mga Organisasyon',
      elections: 'Mga Eleksyon',
      voting: 'Online nga Pagbotar',
      results: 'Live nga Resulta',
      voters: 'Lista sa Botante',
      users: 'Mga Gumagamit',
      reports: 'Mga Report',
      hub: 'Debate ug Balita',
      security: 'Seguridad ug Log',
      settings: 'Mga Setting',
      profile: 'Akong Profile',
    },
    actions: {
      signIn: 'Sulod',
      signOut: 'Gawas',
      castBallot: 'Pagbotar Karon',
      reviewBallot: 'Susiha ang Balota',
      submitVote: 'Ipadala ang Boto',
      cancel: 'Kanselahon',
      save: 'I-save',
      create: 'Paghimo',
      exportPdf: 'I-export PDF',
      exportExcel: 'I-export Excel',
      exportCsv: 'I-export CSV',
      importCsv: 'Mag-import CSV',
      print: 'I-print',
      analyzeWithAi: 'Paghimo og AI Pagsusi',
      initializeSample: 'I-load ang Sample nga Eleksyon',
    },
    labels: {
      totalUsers: 'Kinatibuk-ang Gumagamit',
      totalOrganizations: 'Mga Organisasyon',
      activeElections: 'Aktibong Eleksyon',
      totalCandidates: 'Mga Kandidato',
      totalVoters: 'Rehistradong Botante',
      totalVotes: 'Nabotar nga Balota',
      turnout: 'Turnout sa Botante',
      liveTally: 'Live nga Ihap sa Boto',
      winner: 'Nanguna nga Mananaog',
      anonymousNotice: 'Ang imong gipili nga kandidato gitago nga dili masumpay sa imong pangalan.',
      searchPlaceholder: 'Pangitaa ang eleksyon, kandidato, botante...',
      allOrganizations: 'Tanang Organisasyon',
      maintenanceBanner: 'Maintenance Mode — Gipahunong una ang pagbotar alang sa pag-ayo.',
    },
  },
  fil: {
    appName: 'CivicBallot',
    nav: {
      dashboard: 'Dashboard',
      organizations: 'Mga Organisasyon',
      elections: 'Mga Halalan',
      voting: 'Online na Pagboto',
      results: 'Live na Resulta',
      voters: 'Rehistro ng Botante',
      users: 'Mga Gumagamit',
      reports: 'Mga Ulat',
      hub: 'Debate at Balita',
      security: 'Seguridad at Log',
      settings: 'Mga Setting',
      profile: 'Aking Profile',
    },
    actions: {
      signIn: 'Mag-sign In',
      signOut: 'Mag-sign Out',
      castBallot: 'Bumoto Ngayon',
      reviewBallot: 'Suriin ang Balota',
      submitVote: 'Isumite ang Boto',
      cancel: 'Kanselahin',
      save: 'I-save',
      create: 'Gumawa',
      exportPdf: 'I-export PDF',
      exportExcel: 'I-export Excel',
      exportCsv: 'I-export CSV',
      importCsv: 'Mag-import CSV',
      print: 'I-print',
      analyzeWithAi: 'Gumawa ng AI Pagsusuri',
      initializeSample: 'I-load ang Sample na Halalan',
    },
    labels: {
      totalUsers: 'Kabuuang Gumagamit',
      totalOrganizations: 'Mga Organisasyon',
      activeElections: 'Aktibong Halalan',
      totalCandidates: 'Mga Kandidato',
      totalVoters: 'Rehistradong Botante',
      totalVotes: 'Kabuuang Balota',
      turnout: 'Turnout ng Botante',
      liveTally: 'Real-Time na Bilangan',
      winner: 'Nangungunang Panalo',
      anonymousNotice: 'Ang iyong mga pinili sa balota ay nakahiwalay nang anonymous sa iyong pagkakakilanlan.',
      searchPlaceholder: 'Maghanap ng halalan, kandidato, botante...',
      allOrganizations: 'Lahat ng Organisasyon',
      maintenanceBanner: 'Maintenance Mode — Pansamantalang nakahinto ang pagboto para sa mga botante.',
    },
  },
};
