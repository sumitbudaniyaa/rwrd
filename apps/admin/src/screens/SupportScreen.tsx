import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { Add01Icon, Search01Icon } from '@hugeicons/core-free-icons';
import { motion } from 'framer-motion';
import { SlideUp, FadeIn, useToast } from '@tiptable/ui';
import { MotionButton } from '../components/motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { api, type SupportTicketItem, type CreateSupportTicketInput } from '../services/api.js';

export const SupportScreen: React.FC = () => {
  const { restaurant } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [selectedTicket, setSelectedTicket] = useState<SupportTicketItem | null>(null);

  // Form state
  const [category, setCategory] = useState<CreateSupportTicketInput['category']>('complaint');
  const [priority, setPriority] = useState<CreateSupportTicketInput['priority']>('medium');
  const [subject, setSubject] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);

  const restaurantId = restaurant?.id || '';

  const {
    data: ticketsResponse,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['admin-support-tickets', restaurantId],
    queryFn: () => (restaurantId ? api.getSupportTickets(restaurantId) : null),
    enabled: Boolean(restaurantId),
  });

  const tickets = ticketsResponse?.data || [];

  const createTicketMutation = useMutation({
    mutationFn: (newTicket: CreateSupportTicketInput) =>
      api.createSupportTicket(restaurantId, newTicket),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['admin-support-tickets', restaurantId] });
      toast.success(
        'Ticket Submitted',
        `Support ticket ${data.ticket.ticketNumber} has been opened with our team.`,
      );
      setIsCreateModalOpen(false);
      setSubject('');
      setDescription('');
      setCategory('complaint');
      setPriority('medium');
      setFormError(null);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to submit support ticket.';
      setFormError(msg);
      toast.error('Submission Failed', msg);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (subject.trim().length < 3) {
      setFormError('Subject must be at least 3 characters long.');
      return;
    }
    if (description.trim().length < 10) {
      setFormError('Description must be at least 10 characters long.');
      return;
    }

    createTicketMutation.mutate({
      category,
      priority,
      subject: subject.trim(),
      description: description.trim(),
    });
  };

  const filteredTickets = tickets.filter((t) => {
    if (statusFilter !== 'all' && t.status !== statusFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchSubject = t.subject.toLowerCase().includes(q);
      const matchNumber = t.ticketNumber.toLowerCase().includes(q);
      const matchCategory = t.category.toLowerCase().includes(q);
      if (!matchSubject && !matchNumber && !matchCategory) return false;
    }
    return true;
  });

  const getStatusBadge = (status: SupportTicketItem['status']) => {
    switch (status) {
      case 'open':
        return 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/80';
      case 'in_progress':
        return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/80';
      case 'resolved':
        return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/80';
      case 'closed':
        return 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400 border-stone-200 dark:border-stone-700';
    }
  };

  const getPriorityBadge = (p: SupportTicketItem['priority']) => {
    switch (p) {
      case 'urgent':
        return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/80';
      case 'high':
        return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/80';
      case 'medium':
        return 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700';
      case 'low':
        return 'bg-stone-50 dark:bg-stone-900 text-stone-500 dark:text-stone-400 border-stone-200 dark:border-stone-700';
    }
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header */}
      <SlideUp>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
          <div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif tracking-tight text-stone-900 dark:text-stone-100 font-normal leading-[1.08] text-left">
              support & complaints
            </h1>
            <p className="text-stone-500 dark:text-stone-400 text-sm mt-1">
              raise support requests, report technical issues, or track active complaints
            </p>
          </div>

          <div className="flex items-center gap-3">
            <MotionButton
              onClick={() => {
                setFormError(null);
                setIsCreateModalOpen(true);
              }}
              className="bg-[#FFE862] text-stone-900 font-semibold px-4 py-2.5 rounded-xl text-sm hover:opacity-90 transition-opacity flex items-center gap-2 shadow-sm"
            >
              <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={2} />
              <span>raise ticket</span>
            </MotionButton>
          </div>
        </div>
      </SlideUp>

      {/* Filter Tabs & Search Bar */}
      <SlideUp delay={0.05}>
        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 min-w-0">
          {/* Status Tabs with beUI spring gliding active pill */}
          <div
            role="tablist"
            aria-label="Filter support tickets by status"
            className="flex flex-wrap md:inline-flex md:flex-nowrap items-center gap-1 bg-stone-100/90 dark:bg-stone-800/80 p-1 rounded-xl border border-stone-200/70 dark:border-stone-700 w-full md:w-auto min-w-0"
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
                  className={`relative px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer select-none outline-none focus:outline-none whitespace-nowrap transition-colors duration-150 ${
                    isSelected
                      ? 'text-white dark:text-stone-950'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="admin-support-status-tab"
                      className="absolute inset-0 bg-stone-900 dark:bg-[#FFE862] rounded-lg shadow-xs z-0"
                      transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-72">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
              <HugeiconsIcon icon={Search01Icon} size={15} strokeWidth={1.5} />
            </div>
            <input
              type="text"
              placeholder="Search tickets..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 rounded-xl focus:bg-white dark:focus:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/10 focus:border-stone-400 dark:focus:border-stone-500 transition-all text-stone-800 dark:text-stone-100 dark:placeholder:text-stone-500"
            />
          </div>
        </div>
      </SlideUp>

      {/* Ticket List */}
      <SlideUp delay={0.1}>
        <div className="space-y-4">
          {isLoading ? (
            <div className="p-12 text-center bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800">
              <p className="text-sm text-stone-500 dark:text-stone-400 animate-pulse">
                Loading support tickets...
              </p>
            </div>
          ) : isError ? (
            <div className="p-8 text-center bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800">
              <p className="text-sm text-rose-600 dark:text-rose-400 mb-3">
                Failed to load support tickets.
              </p>
              <button
                type="button"
                onClick={() => refetch()}
                className="cursor-pointer text-xs font-semibold px-3 py-1.5 bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 rounded-lg hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors"
              >
                Try Again
              </button>
            </div>
          ) : filteredTickets.length === 0 ? (
            <div className="p-12 text-center bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 space-y-2">
              <h3 className="text-base font-medium text-stone-900 dark:text-stone-100">
                no tickets found
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-sm mx-auto">
                {tickets.length === 0
                  ? 'You have not raised any support requests or complaints yet. Click "raise ticket" whenever you need assistance.'
                  : 'No tickets matched your filter criteria.'}
              </p>
            </div>
          ) : (
            <div className="grid gap-3">
              {filteredTickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-5 shadow-xs hover:border-stone-300 dark:hover:border-stone-700 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-stone-900 dark:text-stone-100 px-2 py-0.5 bg-stone-100 dark:bg-stone-800 rounded-md border border-stone-200/60 dark:border-stone-700">
                        {ticket.ticketNumber}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-medium capitalize ${getStatusBadge(
                          ticket.status,
                        )}`}
                      >
                        {ticket.status.replace('_', ' ')}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] font-medium capitalize ${getPriorityBadge(
                          ticket.priority,
                        )}`}
                      >
                        {ticket.priority} priority
                      </span>
                      <span className="text-[11px] text-stone-400 dark:text-stone-500 capitalize">
                        • {ticket.category}
                      </span>
                    </div>

                    <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {ticket.subject}
                    </h4>
                    <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2 leading-relaxed">
                      {ticket.description}
                    </p>

                    {ticket.resolutionNote && (
                      <div className="pt-1.5 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                        <span className="font-medium">Resolution available:</span>
                        <span className="truncate italic text-stone-600 dark:text-stone-400">
                          {ticket.resolutionNote}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-stone-100 dark:border-stone-800">
                    <span className="text-[11px] text-stone-400 dark:text-stone-500">
                      {new Date(ticket.createdAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedTicket(ticket)}
                      className="cursor-pointer px-3 py-1.5 text-xs font-medium text-stone-700 dark:text-stone-200 bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-200 dark:border-stone-700 rounded-xl transition-colors"
                    >
                      view details
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </SlideUp>

      {/* Create Ticket Modal */}
      {isCreateModalOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-ticket-title"
            className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-stone-900/60 dark:bg-black/75 backdrop-blur-sm animate-fade-in font-sans"
          >
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-2xl max-w-lg w-full border border-stone-200/90 dark:border-stone-800 shadow-2xl overflow-hidden p-6 space-y-4">
                <div>
                  <h3
                    id="new-ticket-title"
                    className="text-lg font-serif font-normal text-stone-900 dark:text-stone-100 tracking-tight"
                  >
                    raise a support ticket
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                    Describe your issue or complaint in detail. Our support engineers will respond
                    promptly.
                  </p>
                </div>

                {formError && (
                  <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl text-xs text-rose-700 dark:text-rose-300">
                    {formError}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                        Category
                      </label>
                      <select
                        value={category}
                        onChange={(e) =>
                          setCategory(e.target.value as CreateSupportTicketInput['category'])
                        }
                        className="cursor-pointer w-full text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-stone-800 dark:text-stone-100 focus:bg-white dark:focus:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/10 focus:border-stone-400 dark:focus:border-stone-500 transition-all capitalize"
                      >
                        <option value="complaint">Complaint</option>
                        <option value="technical">Technical Issue</option>
                        <option value="billing">Billing Inquiry</option>
                        <option value="request">Feature Request</option>
                        <option value="other">Other</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                        Priority
                      </label>
                      <select
                        value={priority}
                        onChange={(e) =>
                          setPriority(e.target.value as CreateSupportTicketInput['priority'])
                        }
                        className="cursor-pointer w-full text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-stone-800 dark:text-stone-100 focus:bg-white dark:focus:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/10 focus:border-stone-400 dark:focus:border-stone-500 transition-all capitalize"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Subject
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., QR scan routing error at Table 4"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      required
                      className="w-full text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-3 py-2 text-stone-800 dark:text-stone-100 dark:placeholder:text-stone-500 focus:bg-white dark:focus:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/10 focus:border-stone-400 dark:focus:border-stone-500 transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Description
                    </label>
                    <textarea
                      rows={4}
                      placeholder="Describe the issue, steps to reproduce, or any error messages..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      required
                      className="w-full text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl p-3 text-stone-800 dark:text-stone-100 dark:placeholder:text-stone-500 focus:bg-white dark:focus:bg-stone-900 focus:outline-none focus:ring-2 focus:ring-stone-900/10 focus:border-stone-400 dark:focus:border-stone-500 transition-all resize-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-stone-100 dark:border-stone-800">
                    <MotionButton
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={createTicketMutation.isPending}
                      onClick={() => setIsCreateModalOpen(false)}
                      className="px-4 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors"
                    >
                      Cancel
                    </MotionButton>
                    <MotionButton
                      type="submit"
                      size="sm"
                      disabled={createTicketMutation.isPending}
                      className="px-4 py-2 text-xs font-semibold text-stone-900 bg-[#FFE862] rounded-xl hover:opacity-90 transition-opacity shadow-sm"
                    >
                      {createTicketMutation.isPending ? 'Submitting...' : 'submit ticket'}
                    </MotionButton>
                  </div>
                </form>
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}

      {/* Ticket Details Modal */}
      {selectedTicket &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ticket-details-title"
            className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-stone-900/60 dark:bg-black/75 backdrop-blur-sm animate-fade-in font-sans"
          >
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-2xl max-w-lg w-full border border-stone-200/90 dark:border-stone-800 shadow-2xl overflow-hidden p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-mono text-xs font-semibold text-stone-900 dark:text-stone-100 px-2 py-0.5 bg-stone-100 dark:bg-stone-800 rounded-md border border-stone-200/60 dark:border-stone-700">
                      {selectedTicket.ticketNumber}
                    </span>
                    <h3
                      id="ticket-details-title"
                      className="text-base font-serif font-normal text-stone-900 dark:text-stone-100 tracking-tight mt-1"
                    >
                      ticket details
                    </h3>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full border text-xs font-medium capitalize ${getStatusBadge(
                      selectedTicket.status,
                    )}`}
                  >
                    {selectedTicket.status.replace('_', ' ')}
                  </span>
                </div>

                <div className="p-3.5 bg-stone-50 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700 rounded-xl space-y-2 text-xs">
                  <div className="flex items-center justify-between text-stone-600 dark:text-stone-400">
                    <span className="font-medium text-stone-500 dark:text-stone-400">
                      Category:
                    </span>
                    <span className="capitalize font-semibold text-stone-800 dark:text-stone-200">
                      {selectedTicket.category}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-stone-600 dark:text-stone-400">
                    <span className="font-medium text-stone-500 dark:text-stone-400">
                      Priority:
                    </span>
                    <span className="capitalize font-semibold text-stone-800 dark:text-stone-200">
                      {selectedTicket.priority}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-stone-600 dark:text-stone-400">
                    <span className="font-medium text-stone-500 dark:text-stone-400">
                      Submitted On:
                    </span>
                    <span className="text-stone-800 dark:text-stone-200">
                      {new Date(selectedTicket.createdAt).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <h5 className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                    {selectedTicket.subject}
                  </h5>
                  <p className="text-xs text-stone-600 dark:text-stone-300 whitespace-pre-wrap leading-relaxed bg-stone-50/50 dark:bg-stone-800/50 p-3 rounded-xl border border-stone-200/60 dark:border-stone-700">
                    {selectedTicket.description}
                  </p>
                </div>

                {selectedTicket.resolutionNote ? (
                  <div className="p-3.5 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/80 rounded-xl text-xs space-y-1 text-emerald-950 dark:text-emerald-200">
                    <div className="flex items-center justify-between font-semibold text-emerald-800 dark:text-emerald-300">
                      <span>support team resolution</span>
                      {selectedTicket.resolvedAt && (
                        <span className="text-[10px] font-normal text-emerald-700 dark:text-emerald-400">
                          {new Date(selectedTicket.resolvedAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                    <p className="text-emerald-900 dark:text-emerald-200 leading-relaxed whitespace-pre-wrap text-[11px]">
                      {selectedTicket.resolutionNote}
                    </p>
                  </div>
                ) : (
                  <div className="p-3 bg-stone-50 dark:bg-stone-800/60 border border-stone-200/60 dark:border-stone-700 rounded-xl text-xs text-stone-500 dark:text-stone-400 text-center">
                    <span>Our engineering team is actively reviewing your ticket.</span>
                  </div>
                )}

                <div className="flex items-center justify-end pt-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton
                    type="button"
                    size="sm"
                    onClick={() => setSelectedTicket(null)}
                    className="px-4 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 rounded-xl transition-colors"
                  >
                    Close
                  </MotionButton>
                </div>
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}
    </div>
  );
};
