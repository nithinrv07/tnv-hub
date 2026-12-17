import { useState, useEffect, useMemo } from 'react';
import {
  getTasks,
  getVolunteers,
  createTask,
  updateTask,
  updateTaskStatus,
  deleteTask,
  getSubtasks,
  createSubtask,
  updateSubtaskStatus,
  deleteSubtask,
  getTaskWarningState,
  TASK_STATUSES,
  TASK_PRIORITIES,
  STATUS_CONFIG,
  PRIORITY_CONFIG
} from '../../lib/taskService.js';
import { EVENT_DEPARTMENTS } from '../../lib/eventCategories.js';
import MemberSearchPicker from '../MemberSearchPicker.jsx';
import Spinner from '../Spinner.jsx';
import usePolling from '../../lib/usePolling.js';
import { sanitizeSingleLine, sanitizeMultiLine } from '../../lib/collabValidation.js';

const DEPARTMENTS_LIST = EVENT_DEPARTMENTS.filter(d => d !== 'All Departments');

const CATEGORY_SUGGESTIONS = [
  'General Operations',
  'Field Relief & Disaster',
  'Tree Plantation Drive',
  'Health & Medical Camp',
  'Youth Empowerment',
  'Education & Skill Drive',
  'Clean-up & Sanitation',
  'Technology & Digital Support'
];

export default function TaskManager() {
  const [tasks, setTasks] = useState([]);
  const [volunteers, setVolunteers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Filters
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState('General Operations');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskDepartments, setTaskDepartments] = useState([]);
  const [taskLeads, setTaskLeads] = useState([]);
  const [taskAssignees, setTaskAssignees] = useState([]);
  const [taskPriority, setTaskPriority] = useState('MEDIUM');
  const [taskPreDeadline, setTaskPreDeadline] = useState('');
  const [taskDeadline, setTaskDeadline] = useState('');
  const [taskPoints, setTaskPoints] = useState(0);
  const [taskHours, setTaskHours] = useState('');

  // Attachments State
  const [taskFiles, setTaskFiles] = useState([]);
  const [taskLinks, setTaskLinks] = useState([]);
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const clearTaskFieldError = (k) => {
    setFieldErrors(prev => {
      if (!prev[k]) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });
  };

  const validateTaskField = (field, overrides = {}) => {
    const title = sanitizeSingleLine(overrides.title !== undefined ? overrides.title : taskTitle);
    const cat = sanitizeSingleLine(overrides.category !== undefined ? overrides.category : taskCategory);
    const desc = sanitizeMultiLine(overrides.description !== undefined ? overrides.description : taskDesc);
    const deadline = overrides.deadline !== undefined ? overrides.deadline : taskDeadline;
    const preDeadline = overrides.pre_deadline !== undefined ? overrides.pre_deadline : taskPreDeadline;
    const pts = overrides.points !== undefined ? overrides.points : taskPoints;
    const hrs = overrides.hours !== undefined ? overrides.hours : taskHours;

    let msg = '';
    if (field === 'title') {
      if (!title) msg = 'Task title is required.';
      else if (title.length < 3 || title.length > 160) msg = 'Task title must be between 3 and 160 characters.';
    } else if (field === 'category') {
      if (!cat) msg = 'Category is required.';
      else if (cat.length > 80) msg = 'Category cannot exceed 80 characters.';
    } else if (field === 'description') {
      if (!desc) msg = 'Detailed instructions are required.';
      else if (desc.length < 5 || desc.length > 4000) msg = 'Instructions must be between 5 and 4,000 characters.';
    } else if (field === 'deadline') {
      if (!deadline || isNaN(new Date(deadline).getTime())) msg = 'Select a valid final target deadline.';
    } else if (field === 'pre_deadline' && preDeadline) {
      const pre = new Date(preDeadline).getTime();
      const dead = new Date(deadline).getTime();
      if (isNaN(pre)) msg = 'Invalid pre-deadline date.';
      else if (deadline && !isNaN(dead) && pre >= dead) msg = 'Pre-deadline must be earlier than the final deadline.';
    } else if (field === 'hours' && hrs !== '') {
      const n = Number(hrs);
      if (!Number.isFinite(n) || n < 0 || n > 1000) msg = 'Work hours must be between 0 and 1,000.';
    } else if (field === 'points') {
      const n = Number(pts);
      if (!Number.isFinite(n) || n < 0 || n > 100000) msg = 'Task points must be between 0 and 100,000.';
    }
    setFieldErrors(prev => {
      const next = { ...prev };
      if (msg) next[field] = msg;
      else delete next[field];
      return next;
    });
    return msg;
  };

  // Delete State
  const [deleteId, setDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Status updating indicator
  const [updatingId, setUpdatingId] = useState(null);

  // Subtask states
  const [subtasksByTask, setSubtasksByTask] = useState({});
  const [expandedTaskId, setExpandedTaskId] = useState(null);
  const [subtaskLoadingId, setSubtaskLoadingId] = useState(null);

  // New subtask modal / form per task
  const [subtaskTitleInput, setSubtaskTitleInput] = useState('');
  const [subtaskDescInput, setSubtaskDescInput] = useState('');
  const [subtaskPointsInput, setSubtaskPointsInput] = useState(0);
  const [subtaskAssigneesInput, setSubtaskAssigneesInput] = useState([]);

  const showToast = (msg) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 4500);
  };

  const loadData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const promises = [getTasks()];
    if (showLoading || volunteers.length === 0) {
      promises.push(getVolunteers());
    }
    const [tasksRes, volRes] = await Promise.all(promises);
    if (showLoading) setLoading(false);

    if (tasksRes.ok && Array.isArray(tasksRes.data?.tasks)) {
      setTasks(tasksRes.data.tasks);
      setError('');
    } else if (showLoading) {
      setError(tasksRes.data?.error || 'Unable to load tasks.');
    }

    if (volRes && volRes.ok && Array.isArray(volRes.data?.volunteers)) {
      setVolunteers(volRes.data.volunteers);
    }
  };

  useEffect(() => {
    loadData(true);
  }, []);
  usePolling(() => loadData(false), 30000, { enabled: !isModalOpen });

  // Metrics
  const metrics = useMemo(() => {
    const total = tasks.length;
    const todo = tasks.filter(t => t.status === 'TODO' || t.status === 'NOT_STARTED').length;
    const inProgress = tasks.filter(t => t.status === 'IN_PROGRESS').length;
    const completed = tasks.filter(t => t.status === 'COMPLETED').length;
    const warnings = tasks.filter(t => {
      const w = getTaskWarningState(t);
      return w.level === 'FIRST_WARNING' || w.level === 'YELLOW_WARNING' || w.level === 'RED_WARNING' || w.level === 'OVERDUE';
    }).length;
    return { total, todo, inProgress, completed, warnings };
  }, [tasks]);

  // Filtered Tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter(t => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const inTitle = (t.title || '').toLowerCase().includes(q);
        const inDesc = (t.description || '').toLowerCase().includes(q);
        const inCategory = (t.category || '').toLowerCase().includes(q);
        const inAssignee = (t.assignee_name || '').toLowerCase().includes(q);
        const inDept = Array.isArray(t.departments) && t.departments.some(d => d.toLowerCase().includes(q));
        const inLeads = Array.isArray(t.leads) && t.leads.some(l => (l.name || '').toLowerCase().includes(q));
        const inAssignees = Array.isArray(t.assignees) && t.assignees.some(a => (a.name || '').toLowerCase().includes(q));
        if (!inTitle && !inDesc && !inCategory && !inAssignee && !inDept && !inLeads && !inAssignees) return false;
      }
      return true;
    });
  }, [tasks, statusFilter, priorityFilter, searchQuery]);

  // Handle department toggling
  const toggleDepartment = (dept) => {
    setTaskDepartments(prev =>
      prev.includes(dept) ? prev.filter(d => d !== dept) : [...prev, dept]
    );
  };

  // Handle file uploads
  const handleFileUpload = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const validFiles = [];
    let hasOversized = false;

    files.forEach(file => {
      if (file.size > 3 * 1024 * 1024) {
        hasOversized = true;
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        setTaskFiles(prev => [
          ...prev,
          {
            id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            size: file.size,
            type: file.type || 'application/octet-stream',
            data: reader.result
          }
        ]);
      };
      reader.readAsDataURL(file);
    });

    if (hasOversized) {
      setModalError('One or more files exceeded 3MB. Please use the Link Attachment field below for large files.');
    }
    e.target.value = '';
  };

  const removeFile = (id) => {
    setTaskFiles(prev => prev.filter(f => f.id !== id));
  };

  // Handle link attachments
  const handleAddLink = () => {
    if (!newLinkUrl.trim()) {
      setFieldErrors(prev => ({ ...prev, link_url: 'Enter a link URL before attaching.' }));
      return;
    }
    let url = newLinkUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      url = 'https://' + url;
    }
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
    } catch {
      setFieldErrors(prev => ({ ...prev, link_url: 'Enter a valid http:// or https:// URL.' }));
      return;
    }
    clearTaskFieldError('link_url');
    setTaskLinks(prev => [
      ...prev,
      {
        id: `link-${Date.now()}`,
        title: (sanitizeSingleLine(newLinkTitle) || url).slice(0, 120),
        url
      }
    ]);
    setNewLinkTitle('');
    setNewLinkUrl('');
  };

  const removeLink = (id) => {
    setTaskLinks(prev => prev.filter(l => l.id !== id));
  };

  // Handle Create Task
  const handleCreateTask = async (e) => {
    e.preventDefault();
    const nextErrs = {};
    const checkList = [
      ['title', validateTaskField('title')],
      ['category', validateTaskField('category')],
      ['description', validateTaskField('description')],
      ['deadline', validateTaskField('deadline')],
      ['pre_deadline', validateTaskField('pre_deadline')],
      ['hours', validateTaskField('hours')],
      ['points', validateTaskField('points')]
    ];
    for (const [k, msg] of checkList) {
      if (msg) nextErrs[k] = msg;
    }
    if (taskDepartments.length === 0 && taskLeads.length === 0 && taskAssignees.length === 0) {
      nextErrs.assignment = 'Assign this task to at least one Department, Task Lead, or Member.';
    }

    if (Object.keys(nextErrs).length > 0) {
      setFieldErrors(nextErrs);
      const firstMsg = Object.values(nextErrs)[0];
      setModalError(firstMsg);
      setTimeout(() => {
        const el = document.querySelector('[data-task-form] [aria-invalid="true"]');
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus(); }
      }, 20);
      return;
    }

    setSubmitting(true);
    setModalError('');
    setFieldErrors({});

    const payload = {
      title: sanitizeSingleLine(taskTitle),
      category: sanitizeSingleLine(taskCategory) || 'General Operations',
      description: sanitizeMultiLine(taskDesc),
      departments: taskDepartments,
      leads: taskLeads,
      assignees: taskAssignees,
      priority: taskPriority,
      pre_deadline: taskPreDeadline || null,
      deadline: taskDeadline,
      points: Number(taskPoints) || 0,
      hours: Math.max(0, Number(taskHours) || 0),
      files: taskFiles,
      links: taskLinks
    };

    const res = editingTaskId
      ? await updateTask(editingTaskId, payload)
      : await createTask(payload);
    setSubmitting(false);

    if (res.ok && res.data?.task) {
      const wasEdit = Boolean(editingTaskId);
      setIsModalOpen(false);
      setEditingTaskId(null);
      setTaskTitle('');
      setTaskCategory('General Operations');
      setTaskDesc('');
      setTaskDepartments([]);
      setTaskLeads([]);
      setTaskAssignees([]);
      setTaskPriority('MEDIUM');
      setTaskPreDeadline('');
      setTaskDeadline('');
      setTaskPoints(0);
      setTaskHours('');
      setTaskFiles([]);
      setTaskLinks([]);
      showToast(wasEdit ? 'Task updated successfully.' : 'Task successfully created and delegated.');
      loadData();
    } else {
      setModalError(res.data?.error || (editingTaskId ? 'Failed to update task.' : 'Failed to create task.'));
    }
  };

  const openEditTaskModal = (t) => {
    setEditingTaskId(t.id);
    setTaskTitle(t.title || '');
    setTaskCategory(t.category || 'General Operations');
    setTaskDesc(t.description || '');
    setTaskDepartments(Array.isArray(t.departments) ? t.departments : (t.department ? [t.department] : []));
    setTaskLeads(Array.isArray(t.leads) ? t.leads : []);
    setTaskAssignees(Array.isArray(t.assignees) ? t.assignees : []);
    setTaskPriority(t.priority || 'MEDIUM');
    setTaskPreDeadline(t.pre_deadline ? String(t.pre_deadline).slice(0, 16) : '');
    setTaskDeadline(t.deadline ? String(t.deadline).slice(0, 16) : '');
    setTaskPoints(t.points ?? 0);
    setTaskHours(t.hours ?? '');
    setTaskFiles(Array.isArray(t.files) ? t.files : []);
    setTaskLinks(Array.isArray(t.links) ? t.links : []);
    setModalError('');
    setIsModalOpen(true);
  };

  // Quick Status Update
  const handleStatusChange = async (taskId, newStatus) => {
    setUpdatingId(taskId);
    const res = await updateTaskStatus(taskId, newStatus);
    setUpdatingId(null);
    if (res.ok) {
      showToast(`Task status updated to "${STATUS_CONFIG[newStatus]?.label || newStatus}".`);
      setTasks(prev => prev.map(t => (t.id === taskId ? { ...t, status: newStatus } : t)));
    } else {
      setError(res.data?.error || 'Failed to update task status.');
    }
  };

  // Load and show subtasks
  const handleToggleSubtasks = async (taskId) => {
    if (expandedTaskId === taskId) {
      setExpandedTaskId(null);
      return;
    }

    setExpandedTaskId(taskId);
    setSubtaskLoadingId(taskId);

    const res = await getSubtasks(taskId);
    if (res.ok) {
      setSubtasksByTask(prev => ({
        ...prev,
        [taskId]: res.data?.subtasks || []
      }));
    } else {
      setError(res.data?.error || 'Unable to load subtasks.');
    }

    setSubtaskLoadingId(null);
  };

  // Add a subtask with multiple assignees
  const handleAddSubtask = async (taskId) => {
    const title = subtaskTitleInput.trim();
    if (!title) return;

    const payload = {
      title,
      description: subtaskDescInput.trim(),
      points: Number(subtaskPointsInput) || 0,
      assignees: subtaskAssigneesInput
    };

    const res = await createSubtask(taskId, payload);
    if (res.ok) {
      setSubtasksByTask(prev => ({
        ...prev,
        [taskId]: res.data?.subtasks || [...(prev[taskId] || []), res.data?.subtask]
      }));

      setSubtaskTitleInput('');
      setSubtaskDescInput('');
      setSubtaskPointsInput(0);
      setSubtaskAssigneesInput([]);
      showToast('Subtask successfully created.');
      loadData(false);
    } else {
      setError(res.data?.error || 'Unable to add subtask.');
    }
  };

  // Toggle subtask completion
  const handleSubtaskStatus = async (taskId, subtask) => {
    const res = await updateSubtaskStatus(taskId, subtask.id, !subtask.completed);
    if (res.ok) {
      setSubtasksByTask(prev => ({
        ...prev,
        [taskId]: (prev[taskId] || []).map(s =>
          s.id === subtask.id ? { ...s, completed: !subtask.completed, status: !subtask.completed ? 'COMPLETED' : 'IN_PROGRESS' } : s
        )
      }));
      loadData(false);
    } else {
      setError(res.data?.error || 'Unable to update subtask.');
    }
  };

  // Delete a subtask
  const handleDeleteSubtask = async (taskId, subtaskId) => {
    const res = await deleteSubtask(taskId, subtaskId);
    if (res.ok) {
      setSubtasksByTask(prev => ({
        ...prev,
        [taskId]: (prev[taskId] || []).filter(s => s.id !== subtaskId)
      }));
      showToast('Subtask deleted.');
      loadData(false);
    } else {
      setError(res.data?.error || 'Unable to delete subtask.');
    }
  };

  // Confirm Delete Task
  const handleConfirmDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    const res = await deleteTask(deleteId);
    setDeleting(false);
    if (res.ok) {
      showToast('Task removed successfully.');
      setTasks(prev => prev.filter(t => t.id !== deleteId && t.task_id !== deleteId));
      setDeleteId(null);
    } else {
      setError(res.data?.error || 'Failed to delete task.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      {successMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 shadow-sm flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {successMsg}
          </div>
          <button onClick={() => setSuccessMsg('')} className="text-emerald-700 hover:text-emerald-900 text-xs font-bold">Dismiss</button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900 shadow-sm flex items-center justify-between animate-in fade-in">
          <span>{error}</span>
          <button onClick={() => setError('')} className="text-red-700 hover:text-red-900 text-xs font-bold">Dismiss</button>
        </div>
      )}

      {/* Header with Title and Create Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-brand-green-tint pb-5">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-brand-green-dark">
            Task Management & Operations Hub
          </h2>
          <p className="text-xs text-neutral-muted mt-1">
            Delegate operational duties to multiple departments, assign task leads, set pre-deadlines, and track live member subtask completions.
          </p>
        </div>

        <button
          onClick={() => {
            setEditingTaskId(null);
            setTaskTitle('');
            setTaskCategory('General Operations');
            setTaskDesc('');
            setTaskDepartments([]);
            setTaskLeads([]);
            setTaskAssignees([]);
            setTaskPriority('MEDIUM');
            setTaskPreDeadline('');
            setTaskDeadline('');
            setTaskPoints(0);
            setTaskHours('');
            setTaskFiles([]);
            setTaskLinks([]);
            setModalError('');
            setIsModalOpen(true);
          }}
          className="btn-primary py-2.5 px-5 text-xs font-bold font-display shadow-sm flex items-center justify-center gap-2 shrink-0 self-start sm:self-auto"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
          <span>Create & Delegate Task</span>
        </button>
      </div>

      {/* Metrics Counters Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-2xs">
          <span className="text-[0.6875rem] font-bold text-neutral-500 uppercase">Total Tasks</span>
          <div className="text-2xl font-bold font-display text-neutral-900 mt-1">{metrics.total}</div>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 shadow-2xs">
          <span className="text-[0.6875rem] font-bold text-neutral-600 uppercase">To Do / Pending</span>
          <div className="text-2xl font-bold font-display text-neutral-700 mt-1">{metrics.todo}</div>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 shadow-2xs">
          <span className="text-[0.6875rem] font-bold text-blue-700 uppercase">In Progress</span>
          <div className="text-2xl font-bold font-display text-blue-900 mt-1">{metrics.inProgress}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 shadow-2xs">
          <span className="text-[0.6875rem] font-bold text-emerald-700 uppercase">Completed</span>
          <div className="text-2xl font-bold font-display text-emerald-900 mt-1">{metrics.completed}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 shadow-2xs col-span-2 sm:col-span-1">
          <span className="text-[0.6875rem] font-bold text-rose-700 uppercase">Warnings & Overdue</span>
          <div className="text-2xl font-bold font-display text-rose-900 mt-1 flex items-center gap-1.5">
            {metrics.warnings > 0 && <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />}
            {metrics.warnings}
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-neutral-50 p-3 rounded-2xl border border-neutral-200">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-neutral-400">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search by title, category, department, lead, or member..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-neutral-300 bg-white focus:outline-none focus:border-brand-green"
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="text-xs font-semibold px-3 py-2 rounded-xl border border-neutral-300 bg-white text-neutral-700 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="NOT_STARTED">Not Started</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="SUBMITTED_FOR_REVIEW">In Review</option>
            <option value="COMPLETED">Completed</option>
            <option value="OVERDUE">Overdue</option>
          </select>

          <select
            value={priorityFilter}
            onChange={e => setPriorityFilter(e.target.value)}
            className="text-xs font-semibold px-3 py-2 rounded-xl border border-neutral-300 bg-white text-neutral-700 focus:outline-none"
          >
            <option value="ALL">All Priorities</option>
            <option value="LOW">Low</option>
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
          </select>
        </div>
      </div>

      {/* Task Cards Roster */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-3 h-64" />
          ))}
        </div>
      ) : filteredTasks.length === 0 ? (
        <div className="py-16 text-center bg-white rounded-2xl border border-neutral-200 p-8 space-y-3">
          <div className="w-12 h-12 rounded-full bg-brand-green-tint text-brand-green mx-auto flex items-center justify-center">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
          </div>
          <h3 className="font-bold text-neutral-800 text-base font-display">No tasks found</h3>
          <p className="text-xs text-neutral-muted max-w-sm mx-auto">
            {tasks.length === 0 ? 'No operational tasks have been assigned yet. Click "Create & Delegate Task" to begin.' : 'No tasks match the active filters or search term.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-xs font-semibold text-neutral-muted px-1 flex items-center justify-between">
            <span>Showing {filteredTasks.length} of {tasks.length} tasks</span>
            <span className="text-[0.6875rem] text-brand-green-dark">Volunteer status and subtasks reflect live</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filteredTasks.map(t => {
              const statusCfg = STATUS_CONFIG[t.status] || STATUS_CONFIG.TODO;
              const priorityCfg = PRIORITY_CONFIG[t.priority] || PRIORITY_CONFIG.MEDIUM;
              const warning = getTaskWarningState(t);

              const formattedDeadline = t.deadline
                ? new Date(t.deadline).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : 'No deadline';

              const formattedPreDeadline = t.pre_deadline
                ? new Date(t.pre_deadline).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : null;

              return (
                <div
                  key={t.id}
                  className={`rounded-2xl border p-5 shadow-xs transition-all flex flex-col justify-between ${warning.cardClass}`}
                >
                  <div className="space-y-3.5">
                    {/* Header Badges Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {/* Priority Badge */}
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold border ${priorityCfg.bg} ${priorityCfg.text} ${priorityCfg.border}`}>
                          {priorityCfg.label}
                        </span>

                        {/* Category Badge */}
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-neutral-100 text-neutral-800 border border-neutral-300">
                          📁 {t.category || 'General'}
                        </span>

                        {/* Work Hours Badge */}
                        {Number(t.hours) > 0 && (
                          <span
                            title="Total work hours; divided equally among subtasks and assignees"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200"
                          >
                            ⏱️ {Number(t.hours)}h
                            {Array.isArray(t.subtasks) && t.subtasks.length > 0
                              ? ` (${Math.round((Number(t.hours) / t.subtasks.length) * 10) / 10}h/subtask)`
                              : Array.isArray(t.assignees) && t.assignees.length > 1
                              ? ` (${Math.round((Number(t.hours) / t.assignees.length) * 10) / 10}h/member)`
                              : ''}
                          </span>
                        )}

                        {/* Warning Badge (if active) */}
                        {warning.level !== 'NONE' && warning.level !== 'ON_TRACK' && (
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold border ${warning.badgeClass}`}>
                            {warning.isPulsing && <span className="h-1.5 w-1.5 rounded-full bg-red-600 animate-ping" />}
                            ⚠️ {warning.label}
                          </span>
                        )}
                      </div>

                      {/* Status Selector */}
                      <select
                        disabled={updatingId === t.id}
                        value={t.status}
                        onChange={e => handleStatusChange(t.id, e.target.value)}
                        className={`text-xs font-bold px-2.5 py-1 rounded-lg border cursor-pointer outline-none transition-all ${statusCfg.bg} ${statusCfg.text} ${statusCfg.border}`}
                      >
                        <option value="NOT_STARTED">Not Started</option>
                        <option value="IN_PROGRESS">In Progress</option>
                        <option value="SUBMITTED_FOR_REVIEW">In Review</option>
                        <option value="COMPLETED">Completed</option>
                        <option value="CANCELLED">Cancelled</option>
                        <option value="OVERDUE">Overdue</option>
                        <option value="TODO">To Do</option>
                      </select>
                    </div>

                    {/* Task Title */}
                    <h3 className={`text-base font-bold font-display leading-snug ${
                      t.status === 'COMPLETED' ? 'line-through text-neutral-400' : 'text-neutral-900'
                    }`}>
                      {t.title}
                    </h3>

                    {/* Description */}
                    <p className="text-xs text-neutral-600 leading-relaxed line-clamp-3">
                      {t.description}
                    </p>

                    {/* Departments Section */}
                    {Array.isArray(t.departments) && t.departments.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 text-[0.6875rem]">
                        <span className="font-bold text-neutral-500 mr-1">Departments:</span>
                        {t.departments.map((dept, idx) => (
                          <span key={idx} className="bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-md px-2 py-0.5 font-medium">
                            🏢 {dept.replace(' Department', '')}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Task Leads Section */}
                    {Array.isArray(t.leads) && t.leads.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-bold text-neutral-500 text-[0.6875rem]">Task Leads:</span>
                        {t.leads.map((lead, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-[0.6875rem] font-bold">
                            👑 {lead.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Assigned Members Section */}
                    {Array.isArray(t.assignees) && t.assignees.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-bold text-neutral-500 text-[0.6875rem]">Assigned Members ({t.assignees.length}):</span>
                        {t.assignees.slice(0, 3).map((a, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-neutral-200 text-[0.6875rem] font-medium text-neutral-700">
                            👤 {a.name}
                          </span>
                        ))}
                        {t.assignees.length > 3 && (
                          <span className="text-[0.6875rem] font-bold text-neutral-500">
                            +{t.assignees.length - 3} more
                          </span>
                        )}
                      </div>
                    )}

                    {/* Deadlines Block with Pre-Deadline */}
                    <div className="bg-white/80 rounded-xl p-3 border border-neutral-200/80 space-y-1.5 text-xs">
                      {formattedPreDeadline && (
                        <div className="flex items-center justify-between text-neutral-600">
                          <span className="flex items-center gap-1 font-semibold text-neutral-700">
                            ⏳ Pre-Deadline (1st Warning):
                          </span>
                          <span className="font-mono font-medium">{formattedPreDeadline}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-neutral-800">
                        <span className="flex items-center gap-1 font-bold text-neutral-900">
                          🎯 Target Deadline:
                        </span>
                        <span className="font-mono font-bold text-neutral-900">{formattedDeadline}</span>
                      </div>
                      {warning.level !== 'NONE' && (
                        <div className="text-[0.6875rem] font-semibold text-rose-700 pt-0.5">
                          {warning.message}
                        </div>
                      )}
                    </div>

                    {/* Files & Links Strip */}
                    {((Array.isArray(t.files) && t.files.length > 0) || (Array.isArray(t.links) && t.links.length > 0)) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-neutral-100 text-[0.6875rem]">
                        {Array.isArray(t.files) && t.files.map((file, idx) => (
                          <a
                            key={idx}
                            href={file.data || file.url || '#'}
                            download={file.name}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 font-semibold transition-colors"
                          >
                            📎 {file.name}
                          </a>
                        ))}
                        {Array.isArray(t.links) && t.links.map((link, idx) => (
                          <a
                            key={idx}
                            href={link.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 font-semibold transition-colors"
                          >
                            🔗 {link.title || 'Link'} &rarr;
                          </a>
                        ))}
                      </div>
                    )}

                    {/* Subtasks Management Accordion */}
                    <div className="border border-neutral-200 rounded-xl bg-white p-3 space-y-3">
                      <button
                        type="button"
                        onClick={() => handleToggleSubtasks(t.id)}
                        className="w-full flex justify-between items-center text-xs font-bold text-brand-green-dark"
                      >
                        <span>
                          + Subtasks ({t.completed_subtasks || 0}/{t.total_subtasks || 0} completed)
                        </span>
                        <span>{expandedTaskId === t.id ? '▲' : '▼'}</span>
                      </button>

                      {expandedTaskId === t.id && (
                        <div className="space-y-3 pt-2 border-t border-neutral-100 animate-in fade-in">
                          {subtaskLoadingId === t.id ? (
                            <p className="text-xs text-neutral-muted">Loading subtasks...</p>
                          ) : (
                            <>
                              {(subtasksByTask[t.id] || []).length === 0 ? (
                                <p className="text-xs text-neutral-400 italic">No subtasks created for this task yet.</p>
                              ) : (
                                <div className="space-y-2">
                                  {(subtasksByTask[t.id] || []).map(subtask => {
                                    const assigneesList = Array.isArray(subtask.assignees) ? subtask.assignees : [];
                                    return (
                                      <div
                                        key={subtask.id}
                                        className="p-2.5 rounded-lg border border-neutral-200 bg-neutral-50/60 space-y-2 text-xs"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <label className="flex items-center gap-2 flex-1 cursor-pointer">
                                            <input
                                              type="checkbox"
                                              checked={subtask.completed}
                                              onChange={() => handleSubtaskStatus(t.id, subtask)}
                                              className="rounded text-brand-green focus:ring-brand-green"
                                            />
                                            <span className={`font-semibold ${subtask.completed ? 'line-through text-neutral-400' : 'text-neutral-800'}`}>
                                              {subtask.title}
                                            </span>
                                          </label>

                                          <button
                                            type="button"
                                            onClick={() => handleDeleteSubtask(t.id, subtask.id)}
                                            className="text-[0.6875rem] text-red-500 hover:text-red-700 font-semibold"
                                          >
                                            Delete
                                          </button>
                                        </div>

                                        {/* Assigned members per-subtask status */}
                                        {assigneesList.length > 0 && (
                                          <div className="flex flex-wrap items-center gap-1.5 pl-6 text-[0.6875rem]">
                                            <span className="text-neutral-500 font-medium">Assigned:</span>
                                            {assigneesList.map((a, i) => (
                                              <span
                                                key={i}
                                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[0.625rem] font-semibold ${
                                                  a.status === 'COMPLETED'
                                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                                    : a.status === 'IN_PROGRESS'
                                                    ? 'bg-blue-50 text-blue-800 border-blue-300'
                                                    : 'bg-neutral-100 text-neutral-600 border-neutral-300'
                                                }`}
                                              >
                                                {a.name}: {a.status === 'COMPLETED' ? 'Done ✓' : a.status === 'IN_PROGRESS' ? 'Working ⟳' : 'Pending'}
                                              </span>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Form to add subtask with multi-assignee */}
                              <div className="pt-2 border-t border-neutral-200 space-y-2.5 bg-neutral-50 p-3 rounded-xl">
                                <span className="text-[0.6875rem] font-bold text-neutral-700 uppercase">
                                  Add Subtask
                                </span>
                                <input
                                  type="text"
                                  placeholder="Subtask Title (e.g. Survey Zone 2 Flood Level)..."
                                  value={subtaskTitleInput}
                                  onChange={e => setSubtaskTitleInput(e.target.value)}
                                  className="w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-xs bg-white focus:outline-none focus:border-brand-green"
                                />

                                <MemberSearchPicker
                                  label="Assign Members to this Subtask"
                                  placeholder="Type volunteer name to add to subtask..."
                                  selectedMembers={subtaskAssigneesInput}
                                  onSelectMember={member => setSubtaskAssigneesInput(prev => [...prev, member])}
                                  onRemoveMember={id => setSubtaskAssigneesInput(prev => prev.filter(m => m.id !== id))}
                                />

                                <button
                                  type="button"
                                  onClick={() => handleAddSubtask(t.id)}
                                  className="w-full bg-brand-green hover:bg-emerald-700 text-white py-1.5 rounded-lg text-xs font-semibold shadow-2xs transition-colors"
                                >
                                  + Create Subtask
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="pt-3 mt-3 border-t border-neutral-200/80 flex items-center justify-between text-[0.6875rem]">
                    <span className="text-neutral-400 font-mono text-[0.625rem]">
                      {t.task_id || t.id}
                    </span>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openEditTaskModal(t)}
                        className="text-xs font-semibold text-brand-green-dark hover:text-brand-green hover:underline cursor-pointer"
                      >
                        Edit Task
                      </button>
                      <button
                        onClick={() => setDeleteId(t.id || t.task_id)}
                        className="text-xs font-semibold text-red-600 hover:text-red-800 hover:underline cursor-pointer"
                      >
                        Remove Task
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CREATE & DELEGATE TASK MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-xs p-3 sm:p-4 md:p-6 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-brand-green-tint my-auto max-h-[94vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 shrink-0 bg-white">
              <div>
                <h3 className="text-lg font-bold font-display text-neutral-ink">
                  {editingTaskId ? 'Edit Task' : 'Create & Delegate Task'}
                </h3>
                <p className="text-xs text-neutral-muted mt-0.5">
                  Assign to multiple departments, appoint task leads, set pre-deadlines, and upload reference files.
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-neutral-400 hover:text-neutral-700 text-2xl font-bold leading-none p-1.5 rounded-lg hover:bg-neutral-100 transition-colors"
                aria-label="Close modal"
              >
                &times;
              </button>
            </div>

            {/* Modal Form */}
            <form data-task-form onSubmit={handleCreateTask} noValidate className="flex flex-col flex-1 overflow-hidden">
              <div className="px-6 py-5 overflow-y-auto space-y-4 flex-1">
                {modalError && (
                  <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs font-semibold text-red-800">
                    {modalError}
                  </div>
                )}

                {/* 1. Title */}
                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Task Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    aria-invalid={fieldErrors.title ? 'true' : 'false'}
                    placeholder="e.g. Distribute Emergency Ration Kits in Cuddalore Buffer"
                    value={taskTitle}
                    onChange={e => { setTaskTitle(e.target.value); clearTaskFieldError('title'); }}
                    onBlur={() => validateTaskField('title')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${fieldErrors.title ? 'border-red-500 focus:border-red-600' : 'border-neutral-300 focus:border-brand-green'}`}
                  />
                  {fieldErrors.title && <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors.title}</p>}
                </div>

                {/* 2. Category Field (Master Admin types in details) */}
                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Category <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    aria-invalid={fieldErrors.category ? 'true' : 'false'}
                    placeholder="e.g. Coastal Cyclone Relief, Tree Plantation, Medical Outreach..."
                    value={taskCategory}
                    onChange={e => { setTaskCategory(e.target.value); clearTaskFieldError('category'); }}
                    onBlur={() => validateTaskField('category')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${fieldErrors.category ? 'border-red-500 focus:border-red-600' : 'border-neutral-300 focus:border-brand-green'}`}
                  />
                  {fieldErrors.category && <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors.category}</p>}
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {CATEGORY_SUGGESTIONS.map((cat, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setTaskCategory(cat)}
                        className={`text-[0.6875rem] px-2 py-0.5 rounded-full font-medium border transition-colors ${
                          taskCategory === cat
                            ? 'bg-brand-green text-white border-brand-green'
                            : 'bg-neutral-100 text-neutral-600 border-neutral-200 hover:bg-neutral-200'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3. Assigned Departments (Multi-select) */}
                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Assign to Departments
                  </label>
                  <p className="text-[0.6875rem] text-neutral-muted mb-2">
                    Every volunteer belonging to the selected departments will automatically see this task on their individual dashboard.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto p-2.5 rounded-xl border border-neutral-200 bg-neutral-50/70">
                    {DEPARTMENTS_LIST.map((dept, idx) => {
                      const isSelected = taskDepartments.includes(dept);
                      return (
                        <label
                          key={idx}
                          className={`flex items-center gap-2 p-1.5 rounded-lg text-xs cursor-pointer select-none transition-colors ${
                            isSelected ? 'bg-white font-bold text-brand-green-dark border border-brand-green/30' : 'text-neutral-700 hover:bg-white/60'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleDepartment(dept)}
                            className="rounded text-brand-green focus:ring-brand-green"
                          />
                          <span className="truncate">{dept.replace(' Department', '')}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Task Leads Picker (Database Autocomplete) */}
                <MemberSearchPicker
                  label="Appoint Task Leads"
                  placeholder="Type name, email, or TNV ID of task lead..."
                  selectedMembers={taskLeads}
                  onSelectMember={lead => setTaskLeads(prev => [...prev, lead])}
                  onRemoveMember={id => setTaskLeads(prev => prev.filter(l => l.id !== id))}
                  helpText="Task leads can assign additional team members and manage subtasks."
                />

                {/* 5. Assigned Members Picker (Database Autocomplete) */}
                <MemberSearchPicker
                  label="Assign Direct Members"
                  placeholder="Type volunteer name, email, or TNV ID..."
                  selectedMembers={taskAssignees}
                  onSelectMember={assignee => setTaskAssignees(prev => [...prev, assignee])}
                  onRemoveMember={id => setTaskAssignees(prev => prev.filter(a => a.id !== id))}
                  helpText="Specific volunteers assigned to carry out operations."
                />

                {fieldErrors.assignment && <p className="text-[0.6875rem] font-medium text-red-600">{fieldErrors.assignment}</p>}

                {/* 6. Detailed Instructions */}
                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Detailed Instructions & Guidelines <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    aria-invalid={fieldErrors.description ? 'true' : 'false'}
                    placeholder="Detail the operational tasks, reporting protocols, supply collection points, and safety rules..."
                    value={taskDesc}
                    onChange={e => { setTaskDesc(e.target.value); clearTaskFieldError('description'); }}
                    onBlur={() => validateTaskField('description')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${fieldErrors.description ? 'border-red-500 focus:border-red-600' : 'border-neutral-300 focus:border-brand-green'}`}
                  />
                  {fieldErrors.description && <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors.description}</p>}
                </div>

                {/* 7. Pre-Deadline & Final Deadline */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-amber-50/50 p-3.5 rounded-xl border border-amber-200/80">
                  <div>
                    <label className="block text-xs font-bold text-amber-900 mb-1">
                      Pre-Deadline (1st Warning Trigger)
                    </label>
                    <input
                      type="datetime-local"
                      aria-invalid={fieldErrors.pre_deadline ? 'true' : 'false'}
                      value={taskPreDeadline}
                      onChange={e => { setTaskPreDeadline(e.target.value); clearTaskFieldError('pre_deadline'); }}
                      onBlur={() => validateTaskField('pre_deadline')}
                      className={`w-full rounded-lg border px-3 py-1.5 text-xs bg-white focus:outline-none ${fieldErrors.pre_deadline ? 'border-red-500' : 'border-neutral-300 focus:border-brand-green'}`}
                    />
                    {fieldErrors.pre_deadline && <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors.pre_deadline}</p>}
                    <p className="text-[0.625rem] text-amber-800 mt-1">
                      At this date/time, members get their 1st warning notification.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-900 mb-1">
                      Final Target Deadline <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="datetime-local"
                      required
                      aria-invalid={fieldErrors.deadline ? 'true' : 'false'}
                      value={taskDeadline}
                      onChange={e => { setTaskDeadline(e.target.value); clearTaskFieldError('deadline'); clearTaskFieldError('pre_deadline'); }}
                      onBlur={() => validateTaskField('deadline')}
                      className={`w-full rounded-lg border px-3 py-1.5 text-xs bg-white focus:outline-none font-semibold ${fieldErrors.deadline ? 'border-red-500' : 'border-neutral-300 focus:border-brand-green'}`}
                    />
                    {fieldErrors.deadline && <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors.deadline}</p>}
                    <p className="text-[0.625rem] text-neutral-500 mt-1">
                      Yellow warning at 2 days left, Red warning at 1 day left.
                    </p>
                  </div>
                </div>

                {/* 8. Priority, Work Hours & Task Points */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Priority Level
                    </label>
                    <select
                      value={taskPriority}
                      onChange={e => setTaskPriority(e.target.value)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-brand-green focus:outline-none"
                    >
                      <option value="LOW">Low Priority</option>
                      <option value="MEDIUM">Medium Priority</option>
                      <option value="HIGH">High Priority</option>
                      <option value="URGENT">Urgent</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Work Hours (36h / 3m Quota)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      step="0.5"
                      aria-invalid={fieldErrors.hours ? 'true' : 'false'}
                      value={taskHours}
                      onChange={e => { setTaskHours(e.target.value); clearTaskFieldError('hours'); }}
                      onBlur={() => validateTaskField('hours')}
                      placeholder="e.g. 6"
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${fieldErrors.hours ? 'border-red-500' : 'border-neutral-300 focus:border-brand-green'}`}
                    />
                    {fieldErrors.hours && <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors.hours}</p>}
                    <p className="text-[0.625rem] text-neutral-500 mt-1">
                      Divided equally across assignees or subtasks.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-ink mb-1">
                      Task Points
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      aria-invalid={fieldErrors.points ? 'true' : 'false'}
                      value={taskPoints}
                      onChange={e => { setTaskPoints(e.target.value); clearTaskFieldError('points'); }}
                      onBlur={() => validateTaskField('points')}
                      placeholder="e.g. 50"
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none ${fieldErrors.points ? 'border-red-500' : 'border-neutral-300 focus:border-brand-green'}`}
                    />
                    {fieldErrors.points && <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors.points}</p>}
                  </div>
                </div>

                {/* 9. File Uploads (Max 3MB per file) */}
                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Upload Files & Documents
                  </label>
                  <input
                    type="file"
                    multiple
                    onChange={handleFileUpload}
                    className="w-full text-xs text-neutral-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-brand-green-tint file:text-brand-green-dark hover:file:bg-emerald-200 cursor-pointer"
                  />
                  {taskFiles.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {taskFiles.map(f => (
                        <span key={f.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-900 border border-blue-200 text-xs font-medium">
                          📎 {f.name} ({(f.size / 1024).toFixed(0)} KB)
                          <button type="button" onClick={() => removeFile(f.id)} className="text-red-500 hover:text-red-700 ml-1">×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* 10. External Link Attachments */}
                <div>
                  <label className="block text-xs font-bold text-neutral-ink mb-1">
                    Attach Web Links (Google Drive, Sheets, Docs, Guidelines)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Link Title (e.g. Route Map)"
                      value={newLinkTitle}
                      onChange={e => setNewLinkTitle(e.target.value)}
                      className="w-1/3 rounded-lg border border-neutral-300 px-3 py-1.5 text-xs focus:border-brand-green focus:outline-none"
                    />
                    <input
                      type="url"
                      aria-invalid={fieldErrors.link_url ? 'true' : 'false'}
                      placeholder="https://drive.google.com/..."
                      value={newLinkUrl}
                      onChange={e => { setNewLinkUrl(e.target.value); clearTaskFieldError('link_url'); }}
                      className={`flex-1 rounded-lg border px-3 py-1.5 text-xs focus:outline-none ${fieldErrors.link_url ? 'border-red-500' : 'border-neutral-300 focus:border-brand-green'}`}
                    />
                    <button
                      type="button"
                      onClick={handleAddLink}
                      className="px-3 py-1.5 bg-neutral-200 hover:bg-neutral-300 text-neutral-800 text-xs font-bold rounded-lg"
                    >
                      + Attach
                    </button>
                  </div>
                  {fieldErrors.link_url && <p className="mt-1 text-[0.6875rem] font-medium text-red-600">{fieldErrors.link_url}</p>}
                  {taskLinks.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {taskLinks.map(l => (
                        <span key={l.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-medium">
                          🔗 {l.title}
                          <button type="button" onClick={() => removeLink(l.id)} className="text-red-500 hover:text-red-700 ml-1">×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-neutral-100 shrink-0 bg-neutral-50/80">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-200/70 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-primary px-5 py-2 text-xs font-semibold shadow-sm inline-flex items-center gap-1.5"
                >
                  {submitting && <Spinner className="w-3.5 h-3.5" />}
                  {editingTaskId ? 'Save Changes' : 'Assign Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRM MODAL */}
      {deleteId && (
        <div className="fixed inset-0 z-50 bg-black/50 p-4 flex items-center justify-center animate-fade-in">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-red-200 text-center">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 mx-auto flex items-center justify-center mb-3">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <h4 className="font-bold text-neutral-ink text-base font-display">Delete Task?</h4>
            <p className="text-xs text-neutral-muted mt-1">
              Are you sure you want to remove this task from the coordination roster?
            </p>
            <div className="flex items-center justify-center gap-3 mt-5">
              <button
                onClick={() => setDeleteId(null)}
                disabled={deleting}
                className="px-4 py-2 text-xs font-semibold rounded-lg text-neutral-600 hover:bg-neutral-100"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 inline-flex items-center gap-1.5"
              >
                {deleting && <Spinner className="w-3.5 h-3.5" />}
                Delete Task
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
