// src/pages/rm/admin/TenantsPage.jsx
import React from "react";
import RMListPage from "../components/RMListPage";
import { AdminOnly } from "./parts";

export default function TenantsPage() {
  return (
    <AdminOnly>
      <RMListPage
        title="Tenants"
        endpoint="/api/rmsadmin/tenants"
        columns={[
          { key: "tenantname", label: "Tenant" },
          { key: "contactperson", label: "Contact" },
          { key: "contactemail", label: "Email" },
          { key: "contactmobile", label: "Mobile" },
          { key: "tenant_city", label: "City" },
        ]}
        fields={[
          { key: "tenantname", label: "Tenant name" },
          { key: "contactperson", label: "Contact person" },
          { key: "contactemail", label: "Contact email" },
          { key: "contactmobile", label: "Contact mobile" },
          { key: "tenant_address1", label: "Address line 1" },
          { key: "tenant_address2", label: "Address line 2" },
          { key: "tenant_city", label: "City" },
          { key: "tenant_zip", label: "ZIP / PIN" },
        ]}
      />
    </AdminOnly>
  );
}
