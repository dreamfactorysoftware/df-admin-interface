import { AuthService, LdapService } from './service';
import { TrialInfo } from './trial';

export interface RuleParts {
  sheet?: boolean;
  contacts?: boolean;
  draft?: boolean;
  tries?: boolean;
  /** `off`, or the time: `06:00`. */
  dailyTries?: string;
  replaceKey?: boolean;
  receiverPage?: boolean;
  /** A link for a key keeps for whom it is. */
  linkNames?: boolean;
  configCompare?: boolean;
  /** What was said of a draft stays with the change that made it live. */
  draftNotes?: boolean;
  /** Rows that cost money can be switched on for each API. */
  chargedRows?: boolean;
  mail?: 'ready' | 'not_set_up' | 'no_address';
}

/** `set`: entered by somebody. `network`: right only for a database in the same
 *  network. Null: not known. */
export interface Outgoing {
  address: string | null;
  known: 'set' | 'network' | null;
}

export interface PasswordReset {
  /** Whether a code can be sent by email. */
  byMail: { administrators: boolean; users: boolean };
  installation: 'docker' | 'windows' | 'server';
  /** Sets a new password on the server itself. */
  command: string;
  /** `users`: it refuses administrators. */
  commandFor: 'all' | 'users';
}

export interface Environment {
  authentication: {
    allowOpenRegistration: boolean;
    openRegEmailServiceId: number;
    allowForeverSessions: boolean;
    loginAttribute: string;
    /** What a forgotten password needs here, the same for every account.
     *  Missing on older servers. */
    passwordReset?: PasswordReset;
    adldap: Array<LdapService>;
    oauth: Array<AuthService>;
    saml: Array<AuthService>;
  };
  platform?: {
    version: string;
    bitnamiDemo: boolean;
    isHosted: boolean;
    isTrial: boolean;
    license: string;
    securedPackageExport: boolean;
    licenseKey: string | boolean;
    dbDriver: string;
    installPath: string;
    logPath: string;
    appDebug: boolean;
    logMode: string;
    logLevel: string;
    /** Status codes of refused calls. Missing on older servers: classic. */
    accessStatusCodes?: 'classic' | 'standard';
    /** One-time links for keys are on. Missing on older servers. */
    keyLinks?: boolean;
    /** Deleting the sample data can delete its file as well. */
    sampleFile?: boolean;
    /** Parts of the server that Rules and its pages use. A missing entry is a
     *  missing part; without `rules` it is an older server. */
    rules?: RuleParts;
    /** A row condition can take its value from whoever calls. */
    callerFilters?: boolean;
    cacheDriver: string;
    packages: Array<{
      name: string;
      version: string;
    }>;
    dfInstanceId: string;
    rootAdminExists: boolean;
    /** df-compliance: the root admin lets other admins view the Admins list. */
    adminsVisibleToNonRoot?: boolean;
    /** DF_INSTALL (e.g. Docker, docker_trial) - sent as install_type. */
    installType?: string;
    /** Injected by dreamfactory/df-trial on trial instances (logged in). */
    trial?: TrialInfo;
  };
  /**
   * Injected by dreamfactory/df-trial BEFORE login, when the backend omits
   * the `platform` block for unauthenticated requests.
   */
  trial?: TrialInfo;
  server: {
    host: string;
    machine: string;
    release: string;
    serverOs: string;
    version: string;
    /** From where databases are called; only for administrators without limits
     *  on a server that knows how to say it. */
    outgoing?: Outgoing | null;
  };
  php?: {
    core: {
      phpVersion: string;
    };
    general: {
      serverApi: string;
    };
  };
  client?: {
    userAgent: string;
    ipAddress: string;
    locale: string;
  };
}

export interface System {
  resource: Array<{
    name: string;
  }>;
}
