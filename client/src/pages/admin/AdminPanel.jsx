import React, { useMemo, useRef, useState, useEffect, lazy, Suspense } from 'react';
import {
  Box, Grid, Card, CardHeader, CardContent, Typography, Divider, List, ListItemButton,
  Dialog, DialogTitle, DialogContent, IconButton, Stack, Collapse, Tooltip, CircularProgress
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useLayoutMode } from '../../shell/layoutMode';
import { CardGrid, SearchPanel, ShellPage, ShellPageHeader } from '../../shell/ui';

// Lazy-load your existing Database Settings page (you already built this)
const DatabaseSettings = lazy(() => import('./DatabaseSettings'));
const DisplaySettings = lazy(() => import('./DisplaySettings'));

/* --------------------------- Resizable Sidebar --------------------------- */
function ResizableSidebar({ width, setWidth, children, min = 200, max = 380 }) {
  const dragging = useRef(false);

  useEffect(() => {
    const onMove = (e) => {
      if (!dragging.current) return;
      const next = Math.min(max, Math.max(min, e.clientX));
      setWidth(next);
    };
    const onUp = () => { dragging.current = false; document.body.style.userSelect = ''; };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [setWidth, min, max]);

  return (
    <Box sx={{ display: 'flex', height: '100%', minHeight: 'calc(100vh - var(--app-top-offset, 64px))' }}>
      <Box
        sx={{
          width,
          borderRight: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
          overflow: 'auto',
        }}
      >
        {children}
      </Box>
      <Box
        onMouseDown={() => { dragging.current = true; document.body.style.userSelect = 'none'; }}
        sx={{
          width: 6,
          cursor: 'col-resize',
          '&:hover': { bgcolor: 'action.hover' },
          bgcolor: 'transparent',
        }}
        aria-label="Resize sidebar"
        role="separator"
      />
    </Box>
  );
}

/* ----------------------------- Helper UI -------------------------------- */
function SectionCard({ title, children }) {
  return (
    <Card elevation={1} className="shell-admin-card" sx={{ height: '100%' }}>
      <CardHeader
        title={<Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{title}</Typography>}
        sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', py: 1, '.MuiCardHeader-title': { fontSize: 14 } }}
      />
      <Divider />
      <CardContent sx={{ pt: 1 }}>{children}</CardContent>
    </Card>
  );
}

function LinkItem({ primary, onClick, bold = false }) {
  return (
    <ListItemButton onClick={onClick} sx={{ py: 0.5 }}>
      <Typography variant="body2" sx={{ fontWeight: bold ? 700 : 400, textDecoration: 'underline 0px' }}>
        {primary}
      </Typography>
    </ListItemButton>
  );
}

/* ------------------------------- Modals --------------------------------- */
function ModalShell({ open, title, onClose, children, maxWidth = 'md' }) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth={maxWidth}>
      <DialogTitle sx={{ pr: 6 }}>
        {title}
        <IconButton onClick={onClose} sx={{ position: 'absolute', right: 8, top: 8 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/* Cards on the page. Each link opens the action with that key (see actionMap). */
const SECTIONS = [
  {
    title: 'Customer Accounts & Billing',
    groups: [
      {
        items: [
          { key: 'cab.manage', label: 'Manage Account' },
          { key: 'cab.newCustomer', label: 'Add New Customer' },
          { key: 'cab.viewEdit', label: 'View & Edit Customer' },
          { key: 'cab.invoices', label: 'Generate Invoices' },
          { key: 'cab.overdue', label: 'Over Due Invoices' },
          { key: 'cab.prevPayments', label: 'Previous Payments' },
        ],
      },
    ],
  },
  {
    title: 'Settings',
    groups: [
      {
        items: [
          { key: 'settings.db', label: 'Database Settings' },
          { key: 'settings.module', label: 'Modify Module Settings' },
          { key: 'settings.display', label: 'Display Settings' },
        ],
      },
    ],
  },
  {
    title: 'Storage Management',
    groups: [
      {
        items: [
          { key: 'storage.util', label: 'Storage Utilization Report', bold: true },
          { key: 'storage.newLocation', label: 'Add New Location' },
          { key: 'storage.newUnit', label: 'Add New Storage Unit' },
          { key: 'storage.newFacility', label: 'Add New Facility' },
        ],
      },
    ],
  },
  {
    title: 'User, Access & Privileges',
    groups: [
      {
        items: [
          { key: 'uap.userList', label: 'User List', bold: true },
          { key: 'uap.customerList', label: 'Customer List', bold: true },
          { key: 'uap.privileges', label: 'Privileges' },
          { key: 'uap.addUser', label: 'Add New User' },
          { key: 'uap.assignRole', label: 'Assign Role to User' },
          { key: 'uap.editRole', label: 'Edit User Role' },
          { key: 'uap.addDept', label: 'Add New Department' },
        ],
      },
    ],
  },
  {
    title: 'Data Management',
    groups: [
      {
        heading: 'Export Data',
        items: [
          { key: 'dm.export.entry', label: 'Export Data Entry Master' },
          { key: 'dm.export.location', label: 'Export Location Master' },
          { key: 'dm.export.fileId', label: 'Export File ID Master' },
        ],
      },
      {
        heading: 'Upload Data',
        items: [
          { key: 'dm.upload.entry', label: 'Upload Data Entry Data' },
          { key: 'dm.upload.inwardFile', label: 'Upload Bulk Inward Data (File)' },
          { key: 'dm.upload.inwardBox', label: 'Upload Bulk Inward Data (Box)' },
        ],
      },
    ],
  },
  {
    title: 'Standard Reports',
    groups: [
      {
        items: [
          { key: 'reports.standard', label: 'Open Standard Reports' },
        ],
      },
    ],
  },
  {
    title: 'Custom Reports',
    groups: [
      {
        items: [
          { key: 'reports.custom', label: 'Open Custom Reports' },
        ],
      },
    ],
  },
  {
    title: 'Records Management',
    groups: [
      {
        items: [
          { key: 'rm.inheritRules', label: 'Inherit Disposition Rules', bold: true },
          { key: 'rm.editRule', label: 'Edit Disposition Rule' },
          { key: 'rm.inheritHold', label: 'Inherit Hold', bold: true },
          { key: 'rm.editHolds', label: 'Edit Holds' },
        ],
      },
    ],
  },
];

// Links whose name, group or card title contains the text; empty cards drop out.
function filterSections(text) {
  const q = text.trim().toLowerCase();
  if (!q) return SECTIONS;
  const has = (value) => String(value || '').toLowerCase().includes(q);
  return SECTIONS.map((section) => ({
    ...section,
    groups: has(section.title)
      ? section.groups
      : section.groups
        .map((g) => ({ ...g, items: has(g.heading) ? g.items : g.items.filter((item) => has(item.label)) }))
        .filter((g) => g.items.length),
  })).filter((section) => section.groups.length);
}

/* --------------------------- Main Admin Page ---------------------------- */
export default function AdminPanel() {
  const { isShell } = useLayoutMode();
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [openModal, setOpenModal] = useState(null); // key of modal
  const [search, setSearch] = useState(''); // shell layout only

  // Left sidebar groups (collapsible)
  const [openAssign, setOpenAssign] = useState(true);
  const [openVisited, setOpenVisited] = useState(true);

  const handleOpen = (key) => setOpenModal(key);
  const handleClose = () => setOpenModal(null);

  // Map of actions to titles (and special components)
  const actionMap = useMemo(
    () => ({
      // Settings
      'settings.db': { title: 'Database Settings', component: <Suspense fallback={<CircularProgress size={20} />}><DatabaseSettings /></Suspense> },
      'settings.module': { title: 'Modify Module Settings' },
      'settings.display': { title: 'Display Settings' },

      // Customer Accounts & Billing
      'cab.manage': { title: 'Manage Account' },
      'cab.newCustomer': { title: 'Add New Customer' },
      'cab.viewEdit': { title: 'View & Edit Customer' },
      'cab.invoices': { title: 'Generate Invoices' },
      'cab.overdue': { title: 'Over Due Invoices' },
      'cab.prevPayments': { title: 'Previous Payments' },

      // Storage
      'storage.util': { title: 'Storage Utilization Report' },
      'storage.newLocation': { title: 'Add New Location' },
      'storage.newUnit': { title: 'Add New Storage Unit' },
      'storage.newFacility': { title: 'Add New Facility' },

      // Users & Privileges
      'uap.userList': { title: 'User List' },
      'uap.customerList': { title: 'Customer List' },
      'uap.privileges': { title: 'Privileges' },
      'uap.addUser': { title: 'Add New User' },
      'uap.assignRole': { title: 'Assign Role to User' },
      'uap.editRole': { title: 'Edit User Role' },
      'uap.addDept': { title: 'Add New Department' },

      // Data Management
      'dm.export.entry': { title: 'Export Data Entry Master' },
      'dm.export.location': { title: 'Export Location Master' },
      'dm.export.fileId': { title: 'Export File ID Master' },
      'dm.upload.entry': { title: 'Upload Data Entry Data' },
      'dm.upload.inwardFile': { title: 'Upload Bulk Inward Data (File)' },
      'dm.upload.inwardBox': { title: 'Upload Bulk Inward Data (Box)' },

      // Reports
      'reports.standard': { title: 'Standard Reports' },
      'reports.custom': { title: 'Custom Reports' },

      // Records Management
      'rm.inheritRules': { title: 'Inherit Disposition Rules' },
      'rm.editRule': { title: 'Edit Disposition Rule' },
      'rm.inheritHold': { title: 'Inherit Hold' },
      'rm.editHolds': { title: 'Edit Holds' },
    }),
    []
  );

  const current = openModal ? actionMap[openModal] : null;

  const cards = filterSections(isShell ? search : '').map((section) => (
    <SectionCard key={section.title} title={section.title}>
      {section.groups.map((group, i) => (
        <React.Fragment key={group.heading || 'links'}>
          {group.heading && <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>{group.heading}</Typography>}
          <List dense sx={i < section.groups.length - 1 ? { mb: 1 } : undefined}>
            {group.items.map((item) => (
              <LinkItem key={item.key} primary={item.label} bold={item.bold} onClick={() => handleOpen(item.key)} />
            ))}
          </List>
        </React.Fragment>
      ))}
    </SectionCard>
  ));

  const modal = (
    <ModalShell
      open={!!openModal}
      title={current?.title || 'Details'}
      onClose={handleClose}
      maxWidth={openModal === 'settings.db' ? 'lg' : 'md'}
    >
      {/* Database Settings renders your full page inside a modal */}
      {openModal === 'settings.db' ? (
        <Box sx={{ py: 1 }}>
          <Suspense fallback={<CircularProgress />}>
            <DatabaseSettings />
          </Suspense>
        </Box>
      ) : openModal === 'settings.display' ? (
        <Suspense fallback={<CircularProgress />}>
          <DisplaySettings />
        </Suspense>
      ) : (
        <Box sx={{ py: 1 }}>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            This is a placeholder modal for: <b>{current?.title}</b>.
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Replace this with the form, table, or settings UI for this action.
          </Typography>
        </Box>
      )}
    </ModalShell>
  );

  // Shell layout: no left navigation; same margins, header and grid as the other pages.
  if (isShell) {
    return (
      <ShellPage>
        <ShellPageHeader eyebrow="Administration" title="Admin panel" description="Accounts, users, storage, data and system settings." />
        <SearchPanel plain value={search} onChange={setSearch} placeholder="Search administration" />
        {cards.length ? (
          <CardGrid>{cards}</CardGrid>
        ) : (
          <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>Nothing matches your search.</Typography>
        )}
        {modal}
      </ShellPage>
    );
  }

  return (
    <Box sx={{ display: 'flex', height: 'calc(100vh - 0px)' }}>
      {/* Left Sidebar (Resizable) */}
      <ResizableSidebar width={sidebarWidth} setWidth={setSidebarWidth}>
        <Box sx={{ p: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>Navigation</Typography>

          {/* My Assignments */}
          <Stack direction="row" alignItems="center" spacing={0.5} onClick={() => setOpenAssign(v => !v)} sx={{ cursor: 'pointer', mb: 1 }}>
            <Tooltip title="Toggle">
              <ExpandMoreIcon sx={{ transform: openAssign ? 'rotate(180deg)' : 'rotate(0deg)', transition: '0.2s' }} />
            </Tooltip>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>My Assignments</Typography>
          </Stack>
          <Collapse in={openAssign}>
            <List dense>
              <LinkItem primary="RWM" onClick={() => handleOpen('reports.standard')} />
              <LinkItem primary="ECM" onClick={() => handleOpen('reports.custom')} />
            </List>
          </Collapse>

          {/* Recently Visited */}
          <Stack direction="row" alignItems="center" spacing={0.5} onClick={() => setOpenVisited(v => !v)} sx={{ cursor: 'pointer', mt: 2, mb: 1 }}>
            <Tooltip title="Toggle">
              <ExpandMoreIcon sx={{ transform: openVisited ? 'rotate(180deg)' : 'rotate(0deg)', transition: '0.2s' }} />
            </Tooltip>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Recently Visited</Typography>
          </Stack>
          <Collapse in={openVisited}>
            <List dense>
              {['Delayed Request','New Invoices','Storage Utilization Report','Destruction Approval','Vital Documents Report','Recent Searches','Saved Searches'].map((t, i) => (
                <LinkItem key={i} primary={t} onClick={() => handleOpen('reports.standard')} />
              ))}
            </List>
          </Collapse>
        </Box>
      </ResizableSidebar>

      {/* Main Content */}
      <Box sx={{ flex: 1, overflow: 'auto' }}>
        <Box sx={{ px: 3, py: 2 }}>
          <Typography variant="h5" sx={{ mb: 2, fontWeight: 700 }}>Administration</Typography>

          <Grid container spacing={2}>
            {cards.map((card) => <Grid item xs={12} md={3} key={card.key}>{card}</Grid>)}
          </Grid>
        </Box>
      </Box>

      {modal}
    </Box>
  );
}
