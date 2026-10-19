package org.dromara.web.enterprise;

/** Runs within the existing organization/auth/import transaction, including recovery. */
public interface EnterpriseOrganizationChangeListener {
    /** Called immediately after the instance lock, before any domain-row locks. */
    default void lockControl() { }
    void changed(long organizationVersion);
}
