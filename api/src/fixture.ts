import { CreateAttempt, OptionId } from '../../shared/src/contract';
import { Exercise, validateExercise } from './exercise';

const options = (texts: string[]) => texts.map((text, i) => ({ id: 'ABCD'[i] as OptionId, text }));
export function fixture(config: CreateAttempt): Exercise {
  const challenging = config.difficulty === 'challenging';
  const part5: Exercise['questions'] = [
    {
      id: 'p5-1', part: 'part5', prompt: challenging
        ? 'Had the supplier notified us earlier, we _____ arranged an alternative delivery.'
        : 'Please submit your expense report _____ Friday afternoon.',
      passageIds: [], options: options(challenging ? ['will have', 'would have', 'had', 'have'] : ['by', 'during', 'while', 'until']),
      correctOptionId: challenging ? 'B' : 'A',
      explanation: challenging ? 'The inverted third conditional uses “Had + subject + past participle” and “would have + past participle” for an unreal past outcome.' : '“By” sets a deadline: the report must be submitted no later than Friday afternoon.',
      distractorNotes: challenging ? '“Will have” describes a future completion; “had” and “have” cannot form the required conditional result.' : '“During” introduces a period, “while” introduces a clause, and “until” describes continuation rather than a submission deadline.', evidence: [],
    },
    {
      id: 'p5-2', part: 'part5', prompt: challenging
        ? 'The proposal, _____ merits were debated at length, was eventually approved.'
        : 'The new scheduling system will help our team work more _____.',
      passageIds: [], options: options(challenging ? ['which', 'whom', 'whose', 'what'] : ['efficient', 'efficiency', 'efficiently', 'efficiencies']),
      correctOptionId: 'C', explanation: challenging ? '“Whose” is the possessive relative pronoun linking the proposal to its merits.' : 'The adverb “efficiently” modifies the verb “work.”',
      distractorNotes: challenging ? '“Which” is not possessive; “whom” refers to people as objects; “what” cannot introduce this relative clause.' : '“Efficient” is an adjective. “Efficiency” and “efficiencies” are nouns, so none can modify “work” here.', evidence: [],
    },
    {
      id: 'p5-3', part: 'part5', prompt: challenging
        ? 'No sooner had the presentation begun _____ the projector stopped working.'
        : 'All visitors are required to _____ in at the reception desk.',
      passageIds: [], options: options(challenging ? ['when', 'than', 'then', 'that'] : ['make', 'sign', 'set', 'take']), correctOptionId: 'B',
      explanation: challenging ? 'The fixed construction is “no sooner … than,” describing one event immediately following another.' : '“Sign in” means to record your arrival, typically at a reception desk.',
      distractorNotes: challenging ? '“When” pairs with “hardly” or “scarcely” in this structure; “then” and “that” do not complete it.' : '“Make in,” “set in,” and “take in” do not mean registering your arrival.', evidence: [],
    },
    {
      id: 'p5-4', part: 'part5', prompt: challenging
        ? 'The revised policy applies to all staff, _____ their length of service.'
        : 'Ms. Patel has managed the customer service department _____ 2022.',
      passageIds: [], options: options(challenging ? ['regardless of', 'in spite', 'according', 'instead'] : ['for', 'since', 'during', 'from']), correctOptionId: challenging ? 'A' : 'B',
      explanation: challenging ? '“Regardless of” means that length of service does not affect whether the policy applies.' : '“Since” introduces a starting point for an action continuing into the present.',
      distractorNotes: challenging ? 'The other expressions would need a different preposition or would change the intended meaning.' : '“For” requires a duration. “During” does not express a starting point; “from” normally needs an endpoint in this construction.', evidence: [],
    },
  ];
  const passages = [{
    id: 'notice', title: 'Email · Office relocation',
    text: challenging
      ? 'To: All staff\nSubject: Relocation update\n\nWe had intended to open the Riverside office on June 3. Although the furniture was delivered yesterday, the safety inspection has been postponed until June 7. Staff must continue using the current office until clearance is issued. The IT team has already transferred the backup servers, but workstation installation is scheduled for June 8. We will confirm a revised opening date after the inspection.'
      : 'To: All staff\nSubject: Friday workspace update\n\nThe third-floor meeting rooms will be closed this Friday while new video equipment is installed. Please use the second-floor rooms for any scheduled meetings. The equipment has already arrived, but installation has not yet started. We expect the third-floor rooms to reopen on Monday morning. Contact Nina in Facilities if you need help changing a room reservation.',
  }, ...(challenging ? [{
    id: 'reply', title: 'Reply · IT team',
    text: 'To: Facilities\nSubject: Re: Relocation update\n\nThe backup servers are running at Riverside. We can install workstations on June 8 only if safety clearance is issued by the evening of June 7. Please notify us as soon as the inspector reports back.',
  }] : [])];
  const part7: Exercise['questions'] = challenging ? [
    { id: 'p7-1', part: 'part7', prompt: 'Which action has already been completed?', passageIds: ['notice'], options: options(['Opening the Riverside office', 'Inspecting the office', 'Transferring the backup servers', 'Installing workstations']), correctOptionId: 'C', explanation: 'The server transfer is explicitly completed; the other actions remain planned or pending.', distractorNotes: 'The original opening date was a plan. The inspection was postponed, and workstation installation is scheduled for a later date.', evidence: [{ passageId: 'notice', quote: 'The IT team has already transferred the backup servers, but workstation installation is scheduled for June 8.' }] },
    { id: 'p7-2', part: 'part7', prompt: 'What must staff do until safety clearance is issued?', passageIds: ['notice'], options: options(['Work at the current office', 'Move to Riverside', 'Work only from home', 'Install their own workstations']), correctOptionId: 'A', explanation: 'Staff are explicitly instructed to remain at the current office.', distractorNotes: 'Riverside is awaiting clearance. Neither working from home nor installing equipment is instructed.', evidence: [{ passageId: 'notice', quote: 'Staff must continue using the current office until clearance is issued.' }] },
    { id: 'p7-3', part: 'part7', prompt: 'What can be inferred from both messages about the June 8 installation?', passageIds: ['notice', 'reply'], options: options(['It has already been completed', 'It depends on timely safety clearance', 'It was cancelled permanently', 'It requires a furniture delivery on June 8']), correctOptionId: 'B', explanation: 'The first message gives the planned date; the reply makes that date conditional on clearance by June 7.', distractorNotes: 'A scheduled action is not completed. No permanent cancellation or June 8 furniture delivery is mentioned.', evidence: [{ passageId: 'notice', quote: 'The IT team has already transferred the backup servers, but workstation installation is scheduled for June 8.' }, { passageId: 'reply', quote: 'We can install workstations on June 8 only if safety clearance is issued by the evening of June 7.' }] },
    { id: 'p7-4', part: 'part7', prompt: 'When will a revised opening date be confirmed?', passageIds: ['notice'], options: options(['Before furniture arrives', 'On June 3 regardless of the inspection', 'After the inspection', 'After all staff move']), correctOptionId: 'C', explanation: 'The message says that confirmation will follow the inspection.', distractorNotes: 'Furniture has already arrived; the original date and staff move are not the stated condition for confirmation.', evidence: [{ passageId: 'notice', quote: 'We will confirm a revised opening date after the inspection.' }] },
  ] : [
    { id: 'p7-1', part: 'part7', prompt: 'Why will the third-floor meeting rooms be closed on Friday?', passageIds: ['notice'], options: options(['The floor is being painted', 'New video equipment is being installed', 'A training event is scheduled', 'The building is being inspected']), correctOptionId: 'B', explanation: 'The email identifies video equipment installation as the reason for the closure.', distractorNotes: 'Painting, training, and inspections are not given as reasons.', evidence: [{ passageId: 'notice', quote: 'The third-floor meeting rooms will be closed this Friday while new video equipment is installed.' }] },
    { id: 'p7-2', part: 'part7', prompt: 'Which action has already been completed?', passageIds: ['notice'], options: options(['Installing the new equipment', 'Reopening the meeting rooms', 'Delivering the equipment', 'Changing every reservation']), correctOptionId: 'C', explanation: 'The equipment has arrived, so its delivery is complete. Installation has not started.', distractorNotes: 'Installation and reopening are future actions; the email does not say all reservations have been changed.', evidence: [{ passageId: 'notice', quote: 'The equipment has already arrived, but installation has not yet started.' }] },
    { id: 'p7-3', part: 'part7', prompt: 'What is suggested about staff with third-floor meetings on Friday?', passageIds: ['notice'], options: options(['They should use rooms on another floor', 'They must cancel all meetings', 'They should install the equipment', 'They can keep using the closed rooms']), correctOptionId: 'A', explanation: 'Using second-floor rooms implies relocating meetings from the closed third floor.', distractorNotes: 'The email offers alternative rooms rather than cancellation. Staff are not asked to install equipment or use closed rooms.', evidence: [{ passageId: 'notice', quote: 'Please use the second-floor rooms for any scheduled meetings.' }] },
    { id: 'p7-4', part: 'part7', prompt: 'Who can help staff change a room reservation?', passageIds: ['notice'], options: options(['The IT director', 'The equipment supplier', 'The receptionist', 'Nina in Facilities']), correctOptionId: 'D', explanation: 'The email names Nina in Facilities as the contact for reservation changes.', distractorNotes: 'The IT director, supplier, and receptionist are not identified as contacts.', evidence: [{ passageId: 'notice', quote: 'Contact Nina in Facilities if you need help changing a room reservation.' }] },
  ];
  return validateExercise({
    title: challenging ? 'Details, decisions & what comes next' : 'A little practice. A clearer understanding.',
    passages: config.mode === 'part5' ? [] : passages,
    questions: config.mode === 'mixed' ? [...part5.slice(0, 3), ...part7.slice(0, 3)] : config.mode === 'part5' ? part5 : part7,
  }, config);
}
