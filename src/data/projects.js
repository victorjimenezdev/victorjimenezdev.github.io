export const workProjects = [
  {
    id: 'media',
    title: 'Media and publishing',
    description:
      'Streaming-service marketing sites and microsites, entertainment, news and multilingual editorial platforms.',
    projectCount: 8,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'education',
    title: 'Education and learning',
    description:
      'University websites, education services and learning platforms.',
    projectCount: 10,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'healthcare',
    title: 'Healthcare and research',
    description: 'Healthcare, research and public-health websites.',
    projectCount: 5,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'business',
    title: 'Commerce and business',
    description:
      'Commerce, product catalogs, business services and corporate platforms.',
    projectCount: 9,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'hospitality',
    title: 'Hospitality and travel',
    description: 'Hotel-chain platforms, booking and travel information.',
    projectCount: 4,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'finance',
    title: 'Financial services',
    description:
      'Multilateral development-bank, financial services and assistance platforms.',
    projectCount: 4,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'public-interest',
    title: 'Public-interest platforms',
    description: 'Government, cultural, environmental and nonprofit websites.',
    projectCount: 10,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'property',
    title: 'Property and housing',
    description: 'Property management and housing websites.',
    projectCount: 2,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'legal',
    title: 'Legal and professional services',
    description:
      'Legal resources, professional services and software websites.',
    projectCount: 3,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'telecom',
    title: 'Telecommunications',
    description:
      'LATAM bill-payment portals with CyberSource, Drupal and Angular; corporate services and customer self-service portals.',
    projectCount: 3,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
  {
    id: 'services',
    title: 'Consumer applications',
    description: 'Community and consumer service applications.',
    projectCount: 2,
    tags: ['Web platforms', 'Product engineering'],
    type: 'professional',
  },
];

export const professionalProjectCount = workProjects.reduce(
  (total, sector) => total + sector.projectCount,
  0
);

export const personalProjects = [
  {
    id: 'video-platform',
    title: 'Video streaming platform',
    description:
      'A Next.js and React front end, GraphQL backend, Socket.IO real-time server with Redis, and AWS CDK infrastructure on ECS and CloudFront.',
    tags: ['Next.js', 'AWS CDK', 'Real-time'],
    type: 'personal',
  },
  {
    id: 'ai-workflow-tooling',
    title: 'AI workflow tooling in Rust',
    description:
      'Rust command-line tools that coordinate AI coding agents, including Claude and ChatGPT, and enforce safety and quality checks. They include an MCP server and a suite for web validations.',
    tags: ['Rust', 'AI workflows', 'MCP'],
    type: 'personal',
  },
  {
    id: 'resilient-aws',
    title: 'Resilient AWS service',
    description:
      'A diploma team project: a Python API on AWS Lambda that degrades and recovers in stages, with DynamoDB state, CloudWatch metrics and k6 tests.',
    tags: ['Python', 'AWS Lambda', 'Resilience'],
    type: 'personal',
    link: 'https://github.com/victorjimenezdev/m3-arquitecturas-resilientes',
  },
  {
    id: 'fleet-alerts',
    title: 'Fleet alert service',
    description:
      'A diploma project: a Python service for AWS Lambda and API Gateway that validates vehicle events and sends emergency alerts, with k6 load tests.',
    tags: ['Python', 'AWS Lambda', 'Load testing'],
    type: 'personal',
    link: 'https://github.com/victorjimenezdev/m2-alerta-flota-python',
  },
  {
    id: 'jira-extractor',
    title: 'Jira ticket extractor',
    description:
      'A JavaScript tool that exports tickets and attachments as structured JSON.',
    tags: ['JavaScript', 'Jira', 'Automation'],
    type: 'personal',
    link: 'https://github.com/victorjimenezdev/jiraextractor',
  },
  {
    id: 'project-context-connector',
    title: 'Project Context Connector',
    description:
      'A Drupal module providing permission-controlled, read-only site snapshots for automation and CI/CD tools.',
    tags: ['Drupal', 'Security', 'Automation'],
    type: 'personal',
    link: 'https://github.com/victorjimenezdev/project_context_connector',
  },
  {
    id: 'project-context-connector-wp',
    title: 'Project Context Connector for WordPress',
    description:
      'A WordPress integration providing read-only site context for external tools and automation workflows.',
    tags: ['WordPress', 'Security', 'Automation'],
    type: 'personal',
    link: 'https://github.com/victorjimenezdev/project-context-connector-wp',
  },
];
