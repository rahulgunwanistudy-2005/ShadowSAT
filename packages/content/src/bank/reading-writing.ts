import { asQuestionId, type Question } from '@shadowsat/contracts';
import { CONTENT_VERSION } from '../version.js';

/**
 * Original reading-writing items. All content is original (provenance: 'original');
 * no College Board questions are reproduced. Answer keys are trusted content used
 * only by the grader.
 */
export const readingWritingQuestions: readonly Question[] = [
  {
    kind: 'mcq',
    questionId: asQuestionId('rw-sva-001'),
    contentVersion: CONTENT_VERSION,
    section: 'reading-writing',
    domain: 'standard-english-conventions',
    skill: 'subject-verb-agreement',
    questionClass: 'rw.form-structure-sense',
    difficulty: 2,
    estimatedTime: { min: 25, max: 55 },
    toolEligible: false,
    representationTags: ['single-sentence'],
    provenance: 'original',
    prompt:
      'Which choice completes the text so that it conforms to the conventions of Standard English?\n\nThe collection of rare manuscripts ______ housed in a climate-controlled vault beneath the library.',
    choices: [
      { id: 'A', text: 'are' },
      { id: 'B', text: 'is' },
      { id: 'C', text: 'were' },
      { id: 'D', text: 'have been' },
    ],
    answerKey: { correctChoiceId: 'B' },
  },
  {
    kind: 'mcq',
    questionId: asQuestionId('rw-bound-001'),
    contentVersion: CONTENT_VERSION,
    section: 'reading-writing',
    domain: 'standard-english-conventions',
    skill: 'boundaries',
    questionClass: 'rw.boundaries',
    difficulty: 3,
    estimatedTime: { min: 30, max: 65 },
    toolEligible: false,
    representationTags: ['single-sentence'],
    provenance: 'original',
    prompt:
      'Which choice completes the text so that it conforms to the conventions of Standard English?\n\nThe experiment produced unexpected results ______ the researchers repeated it three times to be certain.',
    choices: [
      { id: 'A', text: 'results,' },
      { id: 'B', text: 'results' },
      { id: 'C', text: 'results;' },
      { id: 'D', text: 'results, and being that' },
    ],
    answerKey: { correctChoiceId: 'C' },
  },
  {
    kind: 'mcq',
    questionId: asQuestionId('rw-bound-002'),
    contentVersion: CONTENT_VERSION,
    section: 'reading-writing',
    domain: 'standard-english-conventions',
    skill: 'boundaries',
    questionClass: 'rw.boundaries',
    difficulty: 4,
    estimatedTime: { min: 40, max: 85 },
    toolEligible: false,
    representationTags: ['single-sentence', 'nonrestrictive-clause'],
    provenance: 'original',
    prompt:
      'Which choice completes the text so that it conforms to the conventions of Standard English?\n\nThe novelist, whose debut had won several awards ______ spent the next decade writing a single, sprawling sequel.',
    choices: [
      { id: 'A', text: 'awards,' },
      { id: 'B', text: 'awards' },
      { id: 'C', text: 'awards;' },
      { id: 'D', text: 'awards:' },
    ],
    answerKey: { correctChoiceId: 'A' },
  },
  {
    kind: 'mcq',
    questionId: asQuestionId('rw-trans-001'),
    contentVersion: CONTENT_VERSION,
    section: 'reading-writing',
    domain: 'expression-of-ideas',
    skill: 'transitions',
    questionClass: 'rw.transitions',
    difficulty: 3,
    estimatedTime: { min: 35, max: 75 },
    toolEligible: false,
    representationTags: ['two-sentence'],
    provenance: 'original',
    prompt:
      'Which choice completes the text with the most logical transition?\n\nMany amphibians breathe partly through their skin. ______, they are especially vulnerable to pollutants dissolved in the water around them.',
    choices: [
      { id: 'A', text: 'However' },
      { id: 'B', text: 'For example' },
      { id: 'C', text: 'As a result' },
      { id: 'D', text: 'Nevertheless' },
    ],
    answerKey: { correctChoiceId: 'C' },
  },
  {
    kind: 'mcq',
    questionId: asQuestionId('rw-central-001'),
    contentVersion: CONTENT_VERSION,
    section: 'reading-writing',
    domain: 'information-and-ideas',
    skill: 'central-ideas',
    questionClass: 'rw.central-ideas',
    difficulty: 3,
    estimatedTime: { min: 45, max: 95 },
    toolEligible: false,
    representationTags: ['passage'],
    provenance: 'original',
    passage:
      'Urban beekeeping has surged in popularity over the past decade. Advocates note that city bees often encounter a wider variety of flowering plants than their rural counterparts, thanks to the diverse gardens, parks, and balcony planters that characterize dense neighborhoods. Some studies have even found that urban hives produce more honey per season than nearby rural hives.',
    prompt: 'Which choice best states the main idea of the text?',
    choices: [
      {
        id: 'A',
        text: 'Urban environments can offer bees richer foraging opportunities than rural ones.',
      },
      { id: 'B', text: 'Rural beekeeping is rapidly declining as cities expand.' },
      { id: 'C', text: 'Producing honey is the primary goal of most beekeepers.' },
      { id: 'D', text: 'City gardens are planted specifically in order to support bees.' },
    ],
    answerKey: { correctChoiceId: 'A' },
  },
  {
    kind: 'mcq',
    questionId: asQuestionId('rw-evidence-001'),
    contentVersion: CONTENT_VERSION,
    section: 'reading-writing',
    domain: 'information-and-ideas',
    skill: 'command-of-evidence',
    questionClass: 'rw.command-of-evidence',
    difficulty: 4,
    estimatedTime: { min: 50, max: 110 },
    toolEligible: false,
    representationTags: ['passage', 'reasoning'],
    provenance: 'original',
    passage:
      'A researcher hypothesized that students who take handwritten notes retain lecture material better than students who type their notes. In a controlled study, one group wrote notes by hand while another typed them; a week later, both groups took the same comprehension test.',
    prompt: "Which finding, if true, would most directly support the researcher's hypothesis?",
    choices: [
      {
        id: 'A',
        text: 'The typing group reported enjoying the lecture more than the handwriting group.',
      },
      {
        id: 'B',
        text: 'The handwriting group scored significantly higher on the comprehension test.',
      },
      { id: 'C', text: 'Both groups spent a similar amount of time reviewing their notes.' },
      { id: 'D', text: 'The typing group produced more words of notes on average.' },
    ],
    answerKey: { correctChoiceId: 'B' },
  },
];
