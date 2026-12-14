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
export {
  type Dismissal,
  type DismissedResult,
  loadDismissed,
  validateDismissed,
} from "./dismissed.ts";
export {
  deriveFindings,
  type Finding,
  type FindingContext,
  type FindingRecord,
  type FindingState,
  findingKey,
  summariseFindings,
} from "./findings.ts";
export { coveringException, type GateResult, gateBundle, gateMarkdown } from "./gate.ts";
export {
  type CommitStatus,
  createGitHubClient,
  FakeGitHub,
  findingTrailers,
  type GitHubClientOptions,
  type GitHubPort,
  type PullRequest,
  type PullRequestDetail,
  parseGitHubRemote,
} from "./github.ts";
export { type ContractVersion, type RequirementChange, requirementHistory } from "./history.ts";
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
  PROPOSALS_DIR,
  type Proposal,
  type ProposalCheck,
  type SavedProposal,
  saveProposal,
} from "./proposal.ts";
export {
  loadScenarios,
  type Scenario,
  type ScenariosResult,
  scenarioUrl,
  validateScenarios,
} from "./scenarios.ts";
export {
  evaluate,
  type Person,
  type Review,
  type SignaturesInput,
  type SignaturesResult,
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
export type { ValidationError } from "./validation.ts";
export {
  CONTRACTS_DIR,
  contractPaths,
  contractReferenceErrors,
  DISMISSED_PATH,
  type FileReport,
  SCENARIOS_PATH,
  validateWorkspace,
} from "./workspace.ts";
