// Chapters 2–7, references and appendices. Sections are filled in as each feature is built and evidenced.
const { h1, h2, p, pending, figure } = require('../lib');

const A = 'architecture_diagrams/';

module.exports = () => [
  h1('System Architecture'),
  h2('Architectural overview'),
  p('Awaaz Business is a modular monolith in Node.js (Express 5, TypeScript) with a separate Python FastAPI service for the AI stages and background workers that consume Apache Kafka topics. The Next.js web client talks to the API over REST and Socket.IO only, so a future mobile client can reuse the same contracts.'),
  ...figure(A + 'component_architecture.png', 'Component architecture'),
  h2('Frontend and backend architecture'),
  ...figure(A + 'frontend_backend.png', 'Frontend and backend module structure'),
  h2('Voice-pipeline sequence'),
  ...figure(A + 'voice_sequence.png', 'Voice command sequence diagram'),
  h2('Kafka event flow'),
  ...figure(A + 'kafka_event_flow.png', 'Kafka topics, producers and consumer groups'),
  h2('Data model'),
  ...figure(A + 'data_model.png', 'MongoDB data model'),
  h2('Multi-tenant authentication flow'),
  ...figure(A + 'multitenant_auth.png', 'Tenant context from token to query'),
  h2('Deployment architecture'),
  ...figure(A + 'deployment.png', 'Docker Compose deployment'),

  h1('AI Pipeline Design'),
  h2('The four stages'), pending('Phase 5: describe STT, translation, interpretation, validation as implemented'),
  h2('Handling open-ended speech and failures'), pending('Phase 5: paraphrases, multi-action, corrections, questions, unrelated, missing details, low confidence'),
  h2('Action catalogue and JSON schemas'), pending('Phase 4/5: catalogue table generated from the implemented schemas'),
  h2('Model selection, versions and licences'), pending('Phase 5: only models actually run, with exact versions and licences'),
  h2('Per-language evaluation'), pending('Phase 5: ≥ 10 recorded commands per language — requires the student\'s own recordings'),
  h2('Mock mode'), pending('Phase 5'),

  h1('Implementation'),
  ...require('./ch4_stack')(),
  h2('Design system and owner interface'), pending('Phase 7: screenshots'),
  h2('Authentication and onboarding'), pending('Phase 3/7: screenshots'),
  h2('Audio recording and upload'), pending('Phase 5'),
  h2('Confirmation and ambiguity handling'), pending('Phase 5/7'),
  h2('Invoices and payments'), pending('Phase 4'),
  h2('Other business modules'), pending('Phase 4'),
  h2('Customer portal'), pending('Phase 7'),
  h2('Real-time updates'), pending('Phase 6'),

  h1('Multi-Tenancy and Security'),
  ...require('./ch5_security')(),
  h2('Threat table'), pending('Phase 8'),
  h2('OWASP ZAP baseline: before and after'), pending('Phase 8'),
  h2('Audio-retention policy'), pending('Phase 5'),

  h1('Performance and Testing'),
  h2('Redis cache: hit versus miss'), pending('Phase 6'),
  h2('MongoDB indexes and EXPLAIN'), pending('Phase 4/6'),
  h2('Load test'), pending('Phase 8'),
  h2('Failure handling (Kafka and Redis down)'), pending('Phase 8'),
  ...require('./ch6_tests')(),

  h1('Deployment, Monitoring and Conclusion'),
  h2('Deployment with Docker Compose'), pending('Phase 9'),
  h2('Logging, metrics and monitoring'), pending('Phase 6/9'),
  h2('Privacy considerations'), pending('Phase 9'),
  h2('Limitations and future work'), pending('Phase 9'),
  h2('Conclusion'), pending('Phase 9'),

  h1('References', false), pending('collected throughout; IEEE style'),

  h1('Appendix A: Repository and Setup Instructions', false), pending('Phase 9'),
  h1('Appendix B: Declaration of AI Assistants Used', false),
  p('This project was developed with the help of Claude Code (Anthropic), used for code generation, debugging, test writing, diagram generation and drafting of this report. All design decisions were reviewed and understood by the student, and all reported results come from running the system.'),
  h1('Appendix C: Requirements Traceability Matrix', false), pending('generated from docs/REQUIREMENTS_TRACEABILITY.md at each milestone'),
];
