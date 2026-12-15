// @seam/core: Contract loader and validator, scenarios, tokens, findings and the signatures policy.

export {
  ATTESTATIONS_DIR,
  type Attestation,
  type AttestationResult,
  attestationFiles,
  attestationPath,
  loadAttestation,
  validateAttestation,
} from "./attestation.ts";
export { automationClient, automationHistory } from "./automation.ts";
export {
  type Bundle,
  type BundleContract,
  type BundleResult,
  loadBundle,
  type NotChecked,
  type Observation,
  runId,
  runTime,
  validateBundle,
} from "./bundle.ts";
export { checkoutRepo, personToken } from "./checkout.ts";
export {
  ASSERTION_KINDS,
  type AssertionKind,
  type Contract,
  type ContractError,
  type ContractException,
  type ContractResult,
  loadContract,
  OWNER_GROUPS,
  type OwnerGroup,
  type Requirement,
  validateContract,
} from "./contract.ts";
export { type ContractDiff, diffContracts, type RequirementDiff } from "./contract-diff.ts";
export { type DecisionRecord, readDecisions, saveDecision, savePull } from "./decisions.ts";
export {
  type Dismissal,
  type DismissedResult,
  loadDismissed,
  validateDismissed,
} from "./dismissed.ts";
export {
  AGENT_DIR,
  buildDraftInput,
  type CitedObservation,
  checkDraft,
  type Draft,
  type DraftInput,
  type DraftInputResult,
  type DraftKind,
  type DraftResult,
  draftBody,
} from "./draft.ts";
export { type Envelope, readContracts, readEnvelope } from "./envelope.ts";
export {
  deriveFindings,
  type Finding,
  type FindingContext,
  type FindingRecord,
  type FindingState,
  findingKey,
  summariseFindings,
} from "./findings.ts";
export { formatSigned } from "./format.ts";
export {
  type AheadOfCode,
  changedRequirements,
  coveringException,
  type GateResult,
  gateBundle,
  gateMarkdown,
} from "./gate.ts";
export {
  type Check,
  type CommitStatus,
  createGitHubClient,
  FakeGitHub,
  findingTrailers,
  type GitHubClientOptions,
  type GitHubPort,
  type NewReview,
  type PastPullRequest,
  type PullRequest,
  type PullRequestDetail,
  parseGitHubRemote,
  unreachableGitHub,
} from "./github.ts";
export { type ContractVersion, type RequirementChange, requirementHistory } from "./history.ts";
export * from "./implement.ts";
export {
  BUNDLES_DIR,
  bundlePath,
  DB_FILE,
  type IndexResult,
  type IndexSnapshot,
  type LatestScan,
  latestBundlePath,
  type RebuildResult,
  readIndex,
  readScans,
  rebuildIndex,
  type ScanSummary,
} from "./index-db.ts";
export {
  buildIntentInput,
  checkIntent,
  describeRequirement,
  INTENT_AGENT_DIR,
  INTENT_KINDS,
  type IntentAnswer,
  type IntentInput,
  type IntentInputResult,
  type IntentOutcome,
  type IntentResult,
  intentBody,
  type KindShape,
  kindShapes,
} from "./intent.ts";
export {
  loadOwners,
  OWNERS_PATH,
  type Owners,
  type OwnersResult,
  validateOwners,
} from "./owners.ts";
export { applyPatch, type PatchOperation, type PatchResult, validatePatch } from "./patch.ts";
export {
  checkProposal,
  listProposals,
  loadProposal,
  markPublished,
  PROPOSALS_DIR,
  type Proposal,
  type ProposalCheck,
  type SavedProposal,
  saveProposal,
} from "./proposal.ts";
export {
  type ContractFileReview,
  type DraftPublishing,
  decline,
  type PublishedDraft,
  type PullReview,
  publishDraft,
  publishProposal,
  ReviewError,
  readReview,
  sign,
} from "./review.ts";
export {
  checkRules,
  type Delegated,
  deployedScan,
  loadRule,
  mergeUnderRule,
  RULES_DIR,
  type Rule,
  type RuleBase,
  type RuleFacts,
  type RuleResult,
  ruleInputs,
  rulePaths,
  ruleTrailer,
  ruleTrailers,
  ruleUnmet,
  validateRule,
} from "./rules.ts";
export {
  loadScenarios,
  type Scenario,
  type ScenariosResult,
  scenarioUrl,
  validateScenarios,
} from "./scenarios.ts";
export {
  describeSignatures,
  evaluate,
  type GroupStatus,
  groupStatus,
  type Person,
  type Review,
  type RuleCheck,
  type SignaturesInput,
  type SignaturesResult,
  type SigningRight,
  signingRight,
} from "./signatures.ts";
export {
  type FindingsResult,
  type FindingsState,
  type GitHubStatus,
  readFindings,
} from "./state.ts";
export {
  loadTokens,
  type ResolvedToken,
  resolveToken,
  type Tokens,
  type TokensResult,
  tokenCustomProperty,
  tokenNames,
} from "./tokens.ts";
export { listUsages, type Usage } from "./usages.ts";
export { isRecord, type ValidationError } from "./validation.ts";
export {
  CONTRACTS_DIR,
  contractPaths,
  contractReferenceErrors,
  DISMISSED_PATH,
  type FileReport,
  SCENARIOS_PATH,
  validateWorkspace,
} from "./workspace.ts";
