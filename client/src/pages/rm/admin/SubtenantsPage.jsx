// src/pages/rm/admin/SubtenantsPage.jsx
import React from "react";
import RMListPage from "../components/RMListPage";
import { AdminOnly } from "./parts";

export default function SubtenantsPage() {
  return (
    <AdminOnly>
      <RMListPage
        title="Subtenants"
        endpoint="/api/rmsadmin/subtenants"
        columns={[
          { key: "subtenantname", label: "Subtenant" },
          { key: "tenantid", label: "Tenant #" },
          { key: "contactperson", label: "Contact" },
          { key: "contactemail", label: "Email" },
          { key: "subtenant_city", label: "City" },
        ]}
        fields={[
          {
            key: "tenantid",
            label: "Tenant",
            type: "select-remote",
            url: "/api/rmsadmin/tenant-options",
            labelProp: "name",
            coerce: "int",
          },
          { key: "subtenantname", label: "Subtenant name" },
          { key: "contactperson", label: "Contact person" },
          { key: "contactemail", label: "Contact email" },
          { key: "contactmobile", label: "Contact mobile" },
          { key: "subtenant_address1", label: "Address line 1" },
          { key: "subtenant_address2", label: "Address line 2" },
          { key: "subtenant_city", label: "City" },
          { key: "subtenant_zip", label: "ZIP / PIN" },
        ]}
      />
    </AdminOnly>
  );
}
