import { AuthService, LdapService, Service, ServiceType } from './service';
import { TrialInfo } from './trial';

export interface Environment {
  authentication: {
    allowOpenRegistration: boolean;
    openRegEmailServiceId: number;
    allowForeverSessions: boolean;
    loginAttribute: string;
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
