// SaaS Packages: the account and repository pickers (GET /api/admin/saas-packages/repositories).
type SourceRepository = {account: string; repository: string; defaultBranch?: string};
// Private repositories the GitHub App can read on each allowed account (github.packageAccounts).
export type RepositoryCatalog = {accounts: string[]; repositories: SourceRepository[]};

export function parseRepositoryCatalog(value: unknown): RepositoryCatalog {
  const data = value as RepositoryCatalog | null;
  if (!Array.isArray(data?.accounts) || !Array.isArray(data?.repositories) ||
      !data.accounts.every(account => typeof account === 'string') ||
      !data.repositories.every(item => typeof item?.account === 'string' && typeof item?.repository === 'string'))
    throw Error('The repository list is unavailable.');
  return data;
}

// Accounts in the order configured, shown with GitHub's own spelling when the App can read that account.
export function accountChoices(catalog: RepositoryCatalog) {
  return catalog.accounts.map(account => {
    const spelled = catalog.repositories.find(item => item.account.toLowerCase() === account.toLowerCase())?.account ?? account;
    const count = catalog.repositories.filter(item => item.account.toLowerCase() === account.toLowerCase()).length;
    return {id: account.toLowerCase(), label: spelled, count};
  });
}
export const repositoriesOf = (catalog: RepositoryCatalog, account: string) =>
  catalog.repositories.filter(item => item.account.toLowerCase() === account.toLowerCase());
export const accountOf = (repository: string) => repository.split('/')[0]?.toLowerCase() ?? '';
