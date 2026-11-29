import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CustomerSupportIcon,
  Search01Icon,
  RefreshIcon,
  Cancel01Icon,
  ArrowRight01Icon,
} from '@hugeicons/core-free-icons';
import { motion } from 'framer-motion';
import { SlideUp, FadeIn, useToast } from '@tiptable/ui';
import { Badge } from '../components/Badge.js';
import { useAuth } from '../context/AuthContext.js';
import {
  api,
  type PortalSupportTicketItem,
  type UpdatePortalSupportTicketInput,
} from '../services/api.js';

export const SupportTicketsScreen: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isRestrictedRole = user?.role === 'finance';

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [selectedTicket, setSelectedTicket] = useState<PortalSupportTicketItem | null>(null);

  // Modal edit form state
  const [editStatus, setEditStatus] = useState<PortalSupportTicketItem['status']>('open');
  const [editPriority, setEditPriority] = useState<PortalSupportTicketItem['priority']>('medium');
  const [editResolutionNote, setEditResolutionNote] = useState<string>('');

  const {
    data: ticketsResponse,
    isLoading,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['portal-support-tickets', statusFilter, categoryFilter, priorityFilter, search],
    queryFn: () => {
      const params: {
        status?: string;
        category?: string;
        priority?: string;
        search?: string;
      } = {};
      if (statusFilter !== 'all') params.status = statusFilter;
      if (categoryFilter !== 'all') params.category = categoryFilter;
      if (priorityFilter !== 'all') params.priority = priorityFilter;
      if (search.trim()) params.search = search.trim();
      return api.getSupportTickets(params);
    },
  });

  const tickets = ticketsResponse?.data || [];
  const kpis = ticketsResponse?.kpis || { open: 0, inProgress: 0, resolved: 0, urgent: 0 };

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdatePortalSupportTicketInput }) =>
      api.updateSupportTicket(id, data),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['portal-support-tickets'] });
      toast.success(
        'Ticket Updated',
        `Ticket ${res.ticket.ticketNumber} status updated to ${res.ticket.status.replace('_', ' ')}.`,
      );
      setSelectedTicket(null);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to update ticket.';
      toast.error('Update Failed', msg);
    },
  });

  const handleOpenReview = (ticket: PortalSupportTicketItem) => {
    setSelectedTicket(ticket);
    setEditStatus(ticket.status);
    setEditPriority(ticket.priority);
    setEditResolutionNote(ticket.resolutionNote || '');
  };

  const handleSaveUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;

    updateMutation.mutate({
      id: selectedTicket.id,
      data: {
        status: editStatus,
        priority: editPriority,
        resolutionNote: editResolutionNote.trim() || null,
        assignedStaffId: user?.id || null,
      },
    });
  };

  const renderStatusBadge = (status: PortalSupportTicketItem['status']) => {
    switch (status) {
      case 'open':
        return <Badge variant="accent">Open</Badge>;
      case 'in_progress':
        return <Badge variant="warning">In Progress</Badge>;
      case 'resolved':
        return <Badge variant="success">Resolved</Badge>;
      case 'closed':
        return <Badge variant="neutral">Closed</Badge>;
    }
  };

  const renderPriorityBadge = (priority: PortalSupportTicketItem['priority']) => {
    switch (priority) {
      case 'urgent':
        return <Badge variant="danger">Urgent</Badge>;
      case 'high':
        return <Badge variant="warning">High</Badge>;
      case 'medium':
        return <Badge variant="neutral">Medium</Badge>;
      case 'low':
        return <Badge variant="neutral">Low</Badge>;
    }
  };

  return (
    <div className="space-y-6 max-w-7xl font-sans">
      {/* Page Header */}
      <SlideUp delay={0.05}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <HugeiconsIcon
                icon={CustomerSupportIcon}
                className="w-5 h-5 text-stone-900 dark:text-stone-100"
                strokeWidth={1.5}
              />
              Support &amp; Complaints
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Review incoming complaints, investigate technical tickets, and publish resolution
              notes.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isRestrictedRole && <Badge variant="neutral">Read-only Support View</Badge>}
            <button
              type="button"
              onClick={() => refetch()}
              disabled={isFetching}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors shadow-2xs disabled:opacity-50 cursor-pointer"
            >
              <HugeiconsIcon
                icon={RefreshIcon}
                className={`w-3.5 h-3.5 text-stone-500 dark:text-stone-400 ${
                  isFetching ? 'animate-spin' : ''
                }`}
                strokeWidth={1.5}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </SlideUp>

      {/* Summary KPI Cards */}
      <SlideUp delay={0.1}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-xl shadow-2xs transition-colors duration-200">
            <div className="flex items-center justify-between text-[11px] font-medium text-stone-500 dark:text-stone-400">
              <span>Open Tickets</span>
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
            </div>
            <p className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 mt-1.5">
              {kpis.open}
            </p>
            <p className="text-[11px] text-stone-400 dark:text-stone-500 mt-0.5">
              Awaiting initial triage
            </p>
          </div>

          <div className="p-3.5 bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-xl shadow-2xs transition-colors duration-200">
            <div className="flex items-center justify-between text-[11px] font-medium text-stone-500 dark:text-stone-400">
              <span>In Progress</span>
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
            </div>
            <p className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 mt-1.5">
              {kpis.inProgress}
            </p>
            <p className="text-[11px] text-stone-400 dark:text-stone-500 mt-0.5">
              Active investigation
            </p>
          </div>

          <div className="p-3.5 bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-xl shadow-2xs transition-colors duration-200">
            <div className="flex items-center justify-between text-[11px] font-medium text-stone-500 dark:text-stone-400">
              <span>Resolved</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            </div>
            <p className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 mt-1.5">
              {kpis.resolved}
            </p>
            <p className="text-[11px] text-stone-400 dark:text-stone-500 mt-0.5">
              Resolution published
            </p>
          </div>

          <div className="p-3.5 bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-xl shadow-2xs transition-colors duration-200">
            <div className="flex items-center justify-between text-[11px] font-medium text-stone-500 dark:text-stone-400">
              <span>Urgent Attention</span>
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
            </div>
            <p className="text-xl font-semibold tracking-tight text-stone-900 dark:text-stone-100 mt-1.5">
              {kpis.urgent}
            </p>
            <p className="text-[11px] text-stone-400 dark:text-stone-500 mt-0.5">
              Priority escalation queue
            </p>
          </div>
        </div>
      </SlideUp>

      {/* Main Support Table Card */}
      <SlideUp delay={0.15}>
        <div className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-xl shadow-2xs overflow-hidden transition-colors duration-200">
          {/* Filter & Search Toolbar */}
          <div className="p-3 border-b border-stone-200/80 dark:border-stone-800 space-y-2.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              {/* Search Box */}
              <div className="relative w-full lg:w-64">
                <HugeiconsIcon
                  icon={Search01Icon}
                  className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  placeholder="Search by ticket # or restaurant..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8"
                />
              </div>

              {/* Status Filter Tabs with beUI spring gliding active pill */}
              <div
                role="tablist"
                aria-label="Filter support tickets by status"
                className="inline-flex items-center gap-1 overflow-x-auto max-w-full bg-stone-100/80 dark:bg-stone-800/80 p-0.5 rounded-lg border border-stone-200/70 dark:border-stone-700 self-start lg:self-auto"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'open', label: 'Open' },
                    { id: 'in_progress', label: 'In Progress' },
                    { id: 'resolved', label: 'Resolved' },
                    { id: 'closed', label: 'Closed' },
                  ] as const
                ).map((tab) => {
                  const isSelected = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setStatusFilter(tab.id)}
                      className={`relative px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer select-none outline-none focus:outline-none whitespace-nowrap transition-colors duration-150 ${
                        isSelected
                          ? 'text-white dark:text-stone-900'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                      }`}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId="portal-support-status-tab"
                          className="absolute inset-0 bg-stone-900 dark:bg-white rounded-md shadow-2xs z-0"
                          transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Secondary Attribute Filters */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 dark:border-stone-800/80 text-xs">
              <span className="text-stone-400 dark:text-stone-500 text-[11px] font-medium">
                Filters:
              </span>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="h-7 px-2 text-xs bg-stone-50/70 dark:bg-stone-800 border border-stone-200/90 dark:border-stone-700 rounded-lg text-stone-700 dark:text-stone-300 focus:outline-none focus:border-stone-400 cursor-pointer"
              >
                <option value="all">All Categories</option>
                <option value="complaint">Complaints</option>
                <option value="technical">Technical</option>
                <option value="billing">Billing</option>
                <option value="request">Feature Requests</option>
                <option value="other">Other</option>
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                aria-label="Filter by priority"
                className="h-7 px-2 text-xs bg-stone-50/70 dark:bg-stone-800 border border-stone-200/90 dark:border-stone-700 rounded-lg text-stone-700 dark:text-stone-300 focus:outline-none focus:border-stone-400 cursor-pointer"
              >
                <option value="all">All Priorities</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>

              {(categoryFilter !== 'all' || priorityFilter !== 'all' || search) && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setPriorityFilter('all');
                    setSearch('');
                  }}
                  className="text-[11px] text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 underline underline-offset-2 ml-1 cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {/* Tickets Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-stone-50/70 dark:bg-stone-800/80 border-b border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400 uppercase text-[10px] tracking-wider font-semibold">
                <tr>
                  <th className="py-2.5 px-3.5">Ticket</th>
                  <th className="py-2.5 px-3.5">Restaurant</th>
                  <th className="py-2.5 px-3.5">Subject &amp; Description</th>
                  <th className="py-2.5 px-3.5">Priority</th>
                  <th className="py-2.5 px-3.5">Status</th>
                  <th className="py-2.5 px-3.5">Created</th>
                  <th className="py-2.5 px-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {isLoading ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 text-center text-stone-400 dark:text-stone-500 text-xs"
                    >
                      Loading support tickets...
                    </td>
                  </tr>
                ) : tickets.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-10 text-center text-stone-400 dark:text-stone-500 text-xs"
                    >
                      No support tickets matched the current filter criteria.
                    </td>
                  </tr>
                ) : (
                  tickets.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => handleOpenReview(t)}
                      className="hover:bg-stone-50/60 dark:hover:bg-stone-800/50 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span className="font-mono font-semibold text-stone-900 dark:text-stone-100 block">
                          {t.ticketNumber}
                        </span>
                        <span className="block text-[10px] text-stone-400 dark:text-stone-500 capitalize">
                          {t.category}
                        </span>
                      </td>

                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <span className="font-semibold text-stone-900 dark:text-stone-100 block">
                          {t.restaurantName}
                        </span>
                        <span className="text-[10px] text-stone-400 dark:text-stone-500 font-mono">
                          /{t.restaurantSlug}
                        </span>
                      </td>

                      <td className="py-2.5 px-3.5 max-w-md">
                        <span className="font-medium text-stone-900 dark:text-stone-100 block truncate">
                          {t.subject}
                        </span>
                        <p className="text-stone-500 dark:text-stone-400 line-clamp-1 text-[11px] leading-relaxed">
                          {t.description}
                        </p>
                      </td>

                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        {renderPriorityBadge(t.priority)}
                      </td>

                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        {renderStatusBadge(t.status)}
                      </td>

                      <td className="py-2.5 px-3.5 whitespace-nowrap font-mono text-[11px] text-stone-400 dark:text-stone-500">
                        {new Date(t.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </td>

                      <td
                        className="py-2.5 px-3.5 whitespace-nowrap text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenReview(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 transition-colors cursor-pointer"
                        >
                          <span>Review / Resolve</span>
                          <HugeiconsIcon
                            icon={ArrowRight01Icon}
                            className="w-3 h-3"
                            strokeWidth={1.5}
                          />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </SlideUp>

      {/* Review / Resolve Modal */}
      {selectedTicket &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="review-ticket-title"
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/40 dark:bg-black/70 backdrop-blur-xs animate-fade-in font-sans"
          >
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200/90 dark:border-stone-800 shadow-xl max-w-lg w-full p-5 space-y-3.5 transition-colors duration-200">
                <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-2.5">
                  <div>
                    <h3
                      id="review-ticket-title"
                      className="text-sm font-semibold text-stone-900 dark:text-stone-100"
                    >
                      Review Ticket — {selectedTicket.ticketNumber}
                    </h3>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">
                      Ticket ID:{' '}
                      <span className="font-mono text-stone-700 dark:text-stone-300">
                        {selectedTicket.ticketNumber}
                      </span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedTicket(null)}
                    aria-label="Close ticket modal"
                    className="p-1 text-stone-400 dark:text-stone-500 hover:text-stone-600 dark:hover:text-stone-300 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                  >
                    <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>

                {/* Ticket Context Box */}
                <div className="p-3 bg-stone-50/70 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700 rounded-lg space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <span className="text-stone-400 dark:text-stone-500 block text-[10px] uppercase font-semibold tracking-wider mb-0.5">
                        Restaurant
                      </span>
                      <p className="font-medium text-stone-900 dark:text-stone-100">
                        {selectedTicket.restaurantName}{' '}
                        <span className="font-mono text-[11px] text-stone-500 dark:text-stone-400">
                          /{selectedTicket.restaurantSlug}
                        </span>
                      </p>
                    </div>
                    <div>
                      <span className="text-stone-400 dark:text-stone-500 block text-[10px] uppercase font-semibold tracking-wider mb-0.5">
                        Category &amp; Submitted
                      </span>
                      <p className="text-stone-800 dark:text-stone-200 capitalize">
                        {selectedTicket.category} &bull;{' '}
                        <span className="font-mono text-[11px] text-stone-500 dark:text-stone-400">
                          {new Date(selectedTicket.createdAt).toLocaleDateString()}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-stone-200/60 dark:border-stone-700">
                    <span className="text-stone-400 dark:text-stone-500 block text-[10px] uppercase font-semibold tracking-wider mb-0.5">
                      Subject
                    </span>
                    <p className="font-semibold text-stone-900 dark:text-stone-100 text-xs">
                      {selectedTicket.subject}
                    </p>
                  </div>
                  <div>
                    <span className="text-stone-400 dark:text-stone-500 block text-[10px] uppercase font-semibold tracking-wider mb-1">
                      Reported Issue / Description
                    </span>
                    <p className="text-stone-700 dark:text-stone-300 text-[11px] whitespace-pre-wrap leading-relaxed bg-white dark:bg-stone-900 p-2.5 rounded-lg border border-stone-200/70 dark:border-stone-700">
                      {selectedTicket.description}
                    </p>
                  </div>
                </div>

                {/* Update Form */}
                <form onSubmit={handleSaveUpdate} className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="ticket-edit-status"
                        className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1"
                      >
                        Update Status
                      </label>
                      <select
                        id="ticket-edit-status"
                        value={editStatus}
                        disabled={isRestrictedRole || updateMutation.isPending}
                        onChange={(e) =>
                          setEditStatus(e.target.value as PortalSupportTicketItem['status'])
                        }
                        className="w-full h-8 px-2.5 text-xs bg-stone-50/70 dark:bg-stone-800 border border-stone-200/90 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 focus:outline-none focus:border-stone-400 capitalize cursor-pointer disabled:opacity-60"
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In Progress</option>
                        <option value="resolved">Resolved</option>
                        <option value="closed">Closed</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="ticket-edit-priority"
                        className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1"
                      >
                        Priority Level
                      </label>
                      <select
                        id="ticket-edit-priority"
                        value={editPriority}
                        disabled={isRestrictedRole || updateMutation.isPending}
                        onChange={(e) =>
                          setEditPriority(e.target.value as PortalSupportTicketItem['priority'])
                        }
                        className="w-full h-8 px-2.5 text-xs bg-stone-50/70 dark:bg-stone-800 border border-stone-200/90 dark:border-stone-700 rounded-lg text-stone-800 dark:text-stone-200 focus:outline-none focus:border-stone-400 capitalize cursor-pointer disabled:opacity-60"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="ticket-resolution-note"
                      className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1"
                    >
                      Support Team Resolution Note (visible to restaurant manager)
                    </label>
                    <textarea
                      id="ticket-resolution-note"
                      rows={3}
                      disabled={isRestrictedRole || updateMutation.isPending}
                      placeholder="Explain how the issue was fixed, troubleshooting steps, or closing advice..."
                      value={editResolutionNote}
                      onChange={(e) => setEditResolutionNote(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-stone-50/70 dark:bg-stone-800/60 border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 rounded-xl text-stone-900 dark:text-stone-100 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 resize-none disabled:opacity-60"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                    <button
                      type="button"
                      disabled={updateMutation.isPending}
                      onClick={() => setSelectedTicket(null)}
                      className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 font-medium transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    {!isRestrictedRole && (
                      <button
                        type="submit"
                        disabled={updateMutation.isPending}
                        className="px-3.5 py-1.5 text-xs font-medium text-white dark:text-stone-900 bg-stone-900 hover:bg-black dark:bg-white dark:hover:bg-stone-100 rounded-lg transition-all shadow-2xs disabled:opacity-50 cursor-pointer"
                      >
                        {updateMutation.isPending ? 'Updating...' : 'Save & Update Ticket'}
                      </button>
                    )}
                  </div>
                </form>
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}
    </div>
  );
};
