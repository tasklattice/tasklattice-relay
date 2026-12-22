import { cp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { prepareNemoClawSource } from './prepare-nemoclaw-source.mjs';
const destination = resolve(process.argv[2]);
const release = JSON.parse(await readFile(new URL('../deploy/nemoclaw-release.json', import.meta.url), 'utf8'));
if (process.env.OPENSHELL_VERSION && process.env.OPENSHELL_VERSION !== release.openshellVersion)
  throw new Error('OpenShell must match the selected NemoClaw release cohort.');
const source = join(destination, 'source');
await prepareNemoClawSource({ destination: source, version: release.openshellRevision,
  repository: 'https://github.com/ai-openshell/openshell.git' });
const chart = join(destination, 'openshell');
await cp(join(source, 'deploy/helm/openshell'), chart, { recursive: true });
const manifest = join(chart, 'Chart.yaml');
await writeFile(manifest, (await readFile(manifest, 'utf8'))
  .replace(/^version: .*$/m, `version: ${release.openshellVersion}`)
  .replace(/^appVersion: .*$/m, `appVersion: "${release.openshellVersion}"`));
const certgen = join(chart, 'templates/certgen.yaml');
let text = await readFile(certgen, 'utf8');
function replace(before, after, count = 1) {
  if (text.split(before).length - 1 !== count) throw new Error('Unrecognized OpenShell certgen template; review the chart overlay.');
  text = text.replaceAll(before, after);
}
replace('apiVersion: v1\nkind: ServiceAccount\nmetadata:\n  name: {{ $hookName }}',
  '{{- $sa := .Values.pkiInitJob.serviceAccount | default dict }}\n{{- $saName := $sa.name | default $hookName }}\n{{- if or (not (hasKey $sa "create")) $sa.create }}\napiVersion: v1\nkind: ServiceAccount\nmetadata:\n  name: {{ $saName }}');
const role = '---\napiVersion: rbac.authorization.k8s.io/v1\nkind: Role\n';
replace(role, '---\n{{- end }}\napiVersion: rbac.authorization.k8s.io/v1\nkind: Role\n');
replace('  - kind: ServiceAccount\n    name: {{ $hookName }}', '  - kind: ServiceAccount\n    name: {{ $saName }}');
replace('serviceAccountName: {{ $hookName }}', 'serviceAccountName: {{ $saName }}', 2);
replace('activeDeadlineSeconds: {{ add .Values.pkiInitJob.timeoutSeconds 30 }}',
  'activeDeadlineSeconds: {{ .Values.pkiInitJob.activeDeadlineSeconds | default (add .Values.pkiInitJob.timeoutSeconds 30) }}', 2);
replace('{{- with .Values.imagePullSecrets }}', '{{- with (.Values.pkiInitJob.imagePullSecrets | default .Values.imagePullSecrets) }}', 2);
replace('          imagePullPolicy: {{ .Values.gateway.image.pullPolicy | default .Values.global.image.pullPolicy }}',
  '          imagePullPolicy: {{ .Values.gateway.image.pullPolicy | default .Values.global.image.pullPolicy }}\n          resources:\n            {{- toYaml .Values.resources | nindent 12 }}', 2);
await writeFile(certgen, text);
console.log(`Prepared OpenShell ${release.openshellVersion} from ${release.openshellRevision}.`);
