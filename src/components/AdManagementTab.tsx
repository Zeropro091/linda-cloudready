import React, { useState, useEffect, useRef } from 'react';
import { Plus, Edit2, Trash2, Eye, EyeOff, UploadCloud, ExternalLink, AlertCircle, CheckCircle, Info, X } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { supabase } from '../lib/supabase';
import { Sponsor } from '../types/database.types';

export default function AdManagementTab() {
  const { user, role } = useAuth();
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [notification, setNotification] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const [form, setForm] = useState({
    name: '',
    image_url: '',
    target_url: '',
    duration_seconds: 10,
    frequency: 1,
    is_active: false,
    ad_format: 'horizontal' as Sponsor['ad_format'],
  });

  const AD_FORMATS = [
    { value: 'horizontal', label: 'Leaderboard', size: '728 × 90 px', w: 728, h: 90, shape: 'wide' },
    { value: 'vertical', label: 'Medium Rectangle', size: '300 × 250 px', w: 300, h: 250, shape: 'box' },
    { value: 'native', label: 'In-Feed Native Card', size: '250 × 200 px', w: 250, h: 200, shape: 'box' },
    { value: 'anchor', label: 'Mobile Anchor Banner', size: '320 × 50 px', w: 320, h: 50, shape: 'wide' },
    { value: 'fluid', label: 'Fluid Full-Width', size: '100% × 150 px', w: 970, h: 150, shape: 'wide' },
  ] as const;

  const [isUploadingSponsorImage, setIsUploadingSponsorImage] = useState(false);
  const [isDraggingSponsorImage, setIsDraggingSponsorImage] = useState(false);
  const sponsorImageInputRef = useRef<HTMLInputElement>(null);

  const showNotification = (type: 'success' | 'error' | 'info', message: string) => {
    setNotification({ type, message });
  };

  // Auto-dismiss notification after 4 seconds
  useEffect(() => {
    if (!notification) return;
    const timer = setTimeout(() => {
      setNotification(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [notification]);

  const fetchSponsors = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('ad_sponsors')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      setSponsors((data || []) as Sponsor[]);
    } catch (e: any) {
      console.error('Error fetching ad sponsors', e);
      showNotification('error', `Failed to fetch sponsors: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (role === 'dev') {
      fetchSponsors();
    }
  }, [role]);

  const resetForm = () => {
    setForm({
      name: '',
      image_url: '',
      target_url: '',
      duration_seconds: 10,
      frequency: 1,
      is_active: false,
      ad_format: 'horizontal',
    });
    setEditingId(null);
    setShowForm(false);
  };

  const openEdit = (sp: Sponsor) => {
    setForm({
      name: sp.name || '',
      image_url: sp.image_url || '',
      target_url: sp.target_url || '',
      duration_seconds: sp.duration_seconds ?? 10,
      frequency: sp.frequency ?? 1,
      is_active: sp.is_active ?? false,
      ad_format: sp.ad_format || 'horizontal',
    });
    setEditingId(sp.id);
    setShowForm(true);
  };

  const handleSaveSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showNotification('error', 'Sponsor name is required.');
      return;
    }
    try {
      setLoading(true);
      const payload = {
        name: form.name.trim(),
        image_url: form.image_url || '',
        target_url: form.target_url || '',
        duration_seconds: form.duration_seconds,
        frequency: form.frequency,
        is_active: form.is_active,
        ad_format: form.ad_format,
        created_by: user?.id,
      };

      if (editingId) {
        const { error } = await supabase
          .from('ad_sponsors')
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq('id', editingId);
        if (error) throw error;
        showNotification('success', 'Sponsor updated successfully!');
      } else {
        const { error } = await supabase
          .from('ad_sponsors')
          .insert(payload);
        if (error) throw error;
        showNotification('success', 'Sponsor created successfully!');
      }

      resetForm();
      fetchSponsors();
    } catch (e: any) {
      console.error('Error saving sponsor', e);
      showNotification('error', `Failed to save sponsor: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleActive = async (sp: Sponsor) => {
    try {
      const { error } = await supabase
        .from('ad_sponsors')
        .update({ is_active: !sp.is_active, updated_at: new Date().toISOString() })
        .eq('id', sp.id);
      if (error) throw error;
      showNotification('success', `Sponsor status changed to ${!sp.is_active ? 'Active' : 'Inactive'}.`);
      fetchSponsors();
    } catch (e: any) {
      console.error('Error toggling sponsor', e);
      showNotification('error', `Failed to update status: ${e.message}`);
    }
  };

  const uploadSponsorImage = async (file: File): Promise<string> => {
    const ext = file.name.split('.').pop() ?? 'jpg';
    const path = `sponsors/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

    try {
      const { data, error } = await supabase.storage.from('images').upload(path, file, {
        cacheControl: '3600',
        upsert: false,
      });
      if (error) throw error;
      const { data: urlData } = supabase.storage.from('images').getPublicUrl(data.path);
      try {
        const u = new URL(urlData.publicUrl);
        return u.pathname;
      } catch {
        return urlData.publicUrl;
      }
    } catch (storageError) {
      console.warn('[Sponsor Image] Storage unavailable, falling back to base64:', storageError);
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('Failed to read image file as base64'));
        reader.readAsDataURL(file);
      });
    }
  };

  const handleSponsorImageFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      showNotification('error', 'Please select an image file (JPEG, PNG, WebP, GIF, AVIF, or SVG).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showNotification('error', `Image is too large (${(file.size / 1024 / 1024).toFixed(1)}MB). Maximum allowed is 10MB.`);
      return;
    }
    try {
      setIsUploadingSponsorImage(true);
      const url = await uploadSponsorImage(file);
      setForm(prev => ({ ...prev, image_url: url }));
      showNotification('success', 'Image uploaded successfully!');
    } catch (e: any) {
      console.error('Error uploading sponsor image', e);
      showNotification('error', `Failed to upload image: ${e.message}`);
    } finally {
      setIsUploadingSponsorImage(false);
      setIsDraggingSponsorImage(false);
    }
  };

  const handleDeleteSponsor = async (id: string | number) => {
    if (!confirm('Are you sure you want to delete this sponsor? This cannot be undone.')) return;
    try {
      const { error } = await supabase
        .from('ad_sponsors')
        .delete()
        .eq('id', id);
      if (error) throw error;
      showNotification('success', 'Sponsor deleted successfully!');
      fetchSponsors();
    } catch (e: any) {
      console.error('Error deleting sponsor', e);
      showNotification('error', `Failed to delete sponsor: ${e.message}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {notification && (
        <div 
          className={`fixed top-4 right-4 z-50 flex items-center gap-3 p-4 rounded-xl shadow-2xl transition-all duration-300 transform translate-y-0 border animate-in fade-in slide-in-from-top-4 ${
            notification.type === 'success' 
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
              : notification.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          {notification.type === 'success' && <CheckCircle size={18} className="text-emerald-600" />}
          {notification.type === 'error' && <AlertCircle size={18} className="text-rose-600" />}
          {notification.type === 'info' && <Info size={18} className="text-blue-600" />}
          <span className="text-xs font-semibold">{notification.message}</span>
          <button 
            type="button"
            onClick={() => setNotification(null)}
            className="text-gray-400 hover:text-gray-600 p-0.5 rounded transition bg-transparent border-0 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header card with rich statistics */}
      <div className="bg-gradient-to-r from-slate-900 to-slate-800 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 bottom-0 opacity-10 pointer-events-none transform translate-y-6 translate-x-6">
          <Info size={240} />
        </div>
        
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 relative z-10">
          <div>
            <h2 className="text-2xl font-black tracking-tight">Ad Sponsor Management</h2>
            <p className="text-xs text-slate-300 mt-1 max-w-xl">
              Control the local news banner system. Define targeted ad formats, cycling durations, and custom view frequency gates. Active sponsors automatically display across the network.
            </p>
          </div>
          <button
            type="button"
            onClick={() => { resetForm(); setShowForm(true); }}
            className="flex items-center gap-2 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white font-bold px-5 py-3 rounded-xl shadow-lg transition transform hover:-translate-y-0.5 cursor-pointer border-0"
          >
            <Plus size={18} />
            <span className="text-sm">New Sponsor</span>
          </button>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6 pt-6 border-t border-slate-700/50">
          <div className="bg-slate-800/40 backdrop-blur p-3.5 rounded-xl border border-slate-700/30">
            <div className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Total Sponsors</div>
            <div className="text-xl font-black mt-1 text-slate-100">{sponsors.length}</div>
          </div>
          <div className="bg-slate-800/40 backdrop-blur p-3.5 rounded-xl border border-slate-700/30">
            <div className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Active Displays</div>
            <div className="text-xl font-black mt-1 text-emerald-400">
              {sponsors.filter(s => s.is_active).length}
            </div>
          </div>
          <div className="bg-slate-800/40 backdrop-blur p-3.5 rounded-xl border border-slate-700/30">
            <div className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Ad Formats Active</div>
            <div className="text-xl font-black mt-1 text-sky-400">
              {new Set(sponsors.filter(s => s.is_active).map(s => s.ad_format)).size}
            </div>
          </div>
          <div className="bg-slate-800/40 backdrop-blur p-3.5 rounded-xl border border-slate-700/30">
            <div className="text-[10px] uppercase font-bold tracking-wider text-slate-400">Database Role</div>
            <div className="text-xl font-black mt-1 text-indigo-400 capitalize">{role}</div>
          </div>
        </div>
      </div>

      {/* Add / Edit Form Modal/Panel */}
      {showForm && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-md transition-all duration-300">
          <div className="flex justify-between items-center pb-4 mb-4 border-b border-slate-100">
            <h3 className="font-extrabold text-slate-800 text-base">
              {editingId ? '✏️ Edit Ad Sponsor' : '🚀 Register New Ad Sponsor'}
            </h3>
            <button 
              type="button"
              onClick={resetForm}
              className="text-slate-400 hover:text-slate-600 p-1.5 rounded-full hover:bg-slate-50 transition border-0 cursor-pointer bg-transparent"
            >
              <X size={18} />
            </button>
          </div>

          <form onSubmit={handleSaveSponsor} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {/* Form Input: Name */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">Sponsor Name *</label>
                <input
                  required
                  type="text"
                  className="w-full border border-slate-300 p-3 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-shadow"
                  placeholder="e.g. Indofood, Tokopedia"
                  value={form.name}
                  onChange={e => setForm({ ...form, name: e.target.value })}
                />
              </div>

              {/* Form Input: Target URL */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">Target Click-Through URL</label>
                <input
                  type="url"
                  className="w-full border border-slate-300 p-3 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-shadow"
                  placeholder="https://example.com/promo"
                  value={form.target_url}
                  onChange={e => setForm({ ...form, target_url: e.target.value })}
                />
              </div>

              {/* Form Input: Duration */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">Rotation Duration (seconds)</label>
                <input
                  type="number"
                  min={3}
                  max={120}
                  className="w-full border border-slate-300 p-3 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-shadow"
                  value={form.duration_seconds}
                  onChange={e => setForm({ ...form, duration_seconds: parseInt(e.target.value) || 10 })}
                />
                <span className="text-[10px] text-slate-400 block">Time shown before rotating next sponsor (3–120s)</span>
              </div>

              {/* Form Input: Frequency */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">Display Frequency (1 in N page loads)</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  className="w-full border border-slate-300 p-3 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-shadow"
                  value={form.frequency}
                  onChange={e => setForm({ ...form, frequency: parseInt(e.target.value) || 1 })}
                />
                <span className="text-[10px] text-slate-400 block">1 = always show slot, 5 = show in 20% of slot mounts</span>
              </div>

              {/* Form Input: Format Selector */}
              <div className="md:col-span-2 space-y-2">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">Target Ad Slot Format *</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {AD_FORMATS.map(fmt => (
                    <label
                      key={fmt.value}
                      className={`flex items-center gap-3 p-3 rounded-xl border-2 cursor-pointer transition-all ${
                        form.ad_format === fmt.value
                          ? 'border-blue-600 bg-blue-50/50 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="ad_format"
                        value={fmt.value}
                        checked={form.ad_format === fmt.value}
                        onChange={() => setForm({ ...form, ad_format: fmt.value as any })}
                        className="w-4 h-4 text-blue-600 focus:ring-blue-500 border-slate-300"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-black text-slate-800 truncate">{fmt.label}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{fmt.size}</div>
                      </div>
                      
                      {/* Mini visual mockup structure */}
                      <div
                        className="rounded border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-400 font-bold shrink-0"
                        style={{
                          width: fmt.shape === 'wide' ? 48 : 32,
                          height: fmt.shape === 'wide' ? (fmt.value === 'anchor' ? 6 : fmt.value === 'fluid' ? 10 : 8) : 24,
                          fontSize: 6,
                        }}
                      >
                        {fmt.shape === 'wide' ? '━━' : '▮'}
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Banner Image Uploader Frame */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">
                Ad Banner Image URL / Upload
                <span className="text-[10px] font-normal text-slate-500 ml-1.5 normal-case">
                  ({AD_FORMATS.find(f => f.value === form.ad_format)?.size} recommended)
                </span>
              </label>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                {/* Uploader drag-and-drop zone */}
                <div className="lg:col-span-2">
                  {(() => {
                    const fmt = AD_FORMATS.find(f => f.value === form.ad_format);
                    const previewH = fmt ? Math.min(Math.round(fmt.h * 0.7), 160) : 100;
                    return (
                      <div
                        className={`border-2 border-dashed rounded-2xl flex flex-col items-center justify-center text-center transition-all duration-200 p-4 relative overflow-hidden ${
                          isDraggingSponsorImage
                            ? 'border-emerald-500 bg-emerald-50/50'
                            : 'border-slate-300 hover:border-slate-400 bg-slate-50/30'
                        }`}
                        onDragOver={(e) => { e.preventDefault(); setIsDraggingSponsorImage(true); }}
                        onDragLeave={(e) => { e.preventDefault(); setIsDraggingSponsorImage(false); }}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingSponsorImage(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file) handleSponsorImageFile(file);
                        }}
                        style={{ height: previewH }}
                      >
                        <input
                          type="file"
                          ref={sponsorImageInputRef}
                          className="hidden"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleSponsorImageFile(file);
                          }}
                        />

                        {isUploadingSponsorImage ? (
                          <div className="flex flex-col items-center gap-2 text-blue-600 text-xs font-bold">
                            <UploadCloud size={28} className="animate-bounce" />
                            <span>Uploading Banner asset...</span>
                          </div>
                        ) : form.image_url ? (
                          <div className="absolute inset-0 group">
                            <img
                              src={form.image_url}
                              alt="Uploaded Sponsor banner preview"
                              className="w-full h-full object-contain bg-white p-1"
                              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                            />
                            {/* Overlay Controls */}
                            <div className="absolute inset-0 bg-slate-900/60 flex items-center justify-center gap-3 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button
                                type="button"
                                onClick={() => sponsorImageInputRef.current?.click()}
                                className="bg-white text-slate-800 hover:bg-slate-100 font-bold px-3 py-1.5 rounded-lg text-xs shadow-md transition border-0 cursor-pointer"
                              >
                                Change
                              </button>
                              <button
                                type="button"
                                onClick={() => setForm(prev => ({ ...prev, image_url: '' }))}
                                className="bg-rose-600 text-white hover:bg-rose-700 font-bold px-3 py-1.5 rounded-lg text-xs shadow-md transition border-0 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div 
                            className="flex flex-col items-center gap-2 cursor-pointer w-full h-full justify-center"
                            onClick={() => sponsorImageInputRef.current?.click()}
                          >
                            <UploadCloud size={28} className="text-slate-400" />
                            <div className="text-xs text-slate-600 leading-tight">
                              Drag & Drop your banner image here, or <span className="text-blue-600 font-bold hover:underline">browse files</span>
                            </div>
                            <div className="text-[10px] text-slate-400">Supports PNG, JPG, WebP, SVG (Max 10MB)</div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Direct image url edit field */}
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                  <h4 className="text-[10px] uppercase font-extrabold text-slate-500 tracking-wider">Direct Image URL</h4>
                  <input
                    type="text"
                    className="w-full border border-slate-300 p-2.5 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                    placeholder="https://domain.com/ad.jpg"
                    value={form.image_url}
                    onChange={e => setForm({ ...form, image_url: e.target.value })}
                  />
                  <div className="text-[10px] text-slate-500 leading-normal flex items-start gap-1.5">
                    <Info size={12} className="text-blue-500 shrink-0 mt-0.5" />
                    <span>Upload a banner above, or insert a direct external URL hosting the image. Relative paths work locally.</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Checkboxes & Action controls */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pt-4 border-t border-slate-100 gap-4">
              <label className="flex items-center gap-3 cursor-pointer group">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={e => setForm({ ...form, is_active: e.target.checked })}
                  className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                <div>
                  <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wide block group-hover:text-slate-800">Approved & Active</span>
                  <span className="text-[10px] text-slate-400 block">Visible immediately inside selected slots</span>
                </div>
              </label>

              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 sm:flex-initial px-6 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-sm font-bold shadow transition-all disabled:opacity-50 border-0 cursor-pointer"
                >
                  {loading ? 'Saving...' : editingId ? 'Update Sponsor' : 'Register Sponsor'}
                </button>
                <button
                  type="button"
                  onClick={resetForm}
                  className="flex-1 sm:flex-initial px-5 py-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-sm font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Sponsor list grid */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-extrabold text-xs text-slate-700 uppercase tracking-wider">Registered Sponsors ({sponsors.length})</h3>
          <span className="text-[10px] text-slate-400">Order: Created (Newest First)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/50">
                <th className="p-4 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Sponsor Info</th>
                <th className="p-4 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Format Size</th>
                <th className="p-4 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Status</th>
                <th className="p-4 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Duration</th>
                <th className="p-4 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Frequency</th>
                <th className="p-4 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Target Link</th>
                <th className="p-4 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && sponsors.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 font-semibold text-xs">
                    Loading registered sponsors...
                  </td>
                </tr>
              ) : sponsors.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-12 text-center">
                    <div className="flex flex-col items-center gap-2 max-w-sm mx-auto">
                      <Info size={36} className="text-slate-300" />
                      <div className="font-bold text-slate-800 text-sm">No sponsors registered</div>
                      <div className="text-[11px] text-slate-400">Click "New Sponsor" above to populate the Indonesian local ad campaign system.</div>
                    </div>
                  </td>
                </tr>
              ) : (
                sponsors.map(sp => (
                  <tr key={sp.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        {sp.image_url ? (
                          <div className="w-12 h-12 rounded-xl border border-slate-200 overflow-hidden bg-white shrink-0 flex items-center justify-center p-0.5">
                            <img
                              src={sp.image_url}
                              alt={sp.name}
                              className="w-full h-full object-contain"
                              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                            />
                          </div>
                        ) : (
                          <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center text-sm font-extrabold shrink-0 border border-blue-100">
                            {sp.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-black text-sm text-slate-800 truncate">{sp.name}</div>
                          <div className="text-[10px] text-slate-400 mt-0.5">ID: {sp.id}</div>
                        </div>
                      </div>
                    </td>

                    <td className="p-4">
                      {(() => {
                        const badges: Record<string, { cls: string; label: string }> = {
                          horizontal: { cls: 'bg-sky-50 text-sky-700 border-sky-200', label: '━ Leaderboard' },
                          vertical: { cls: 'bg-purple-50 text-purple-700 border-purple-200', label: '▮ Rectangular' },
                          native: { cls: 'bg-amber-50 text-amber-700 border-amber-200', label: '◧ In-Feed' },
                          anchor: { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: '▬ Mobile Anchor' },
                          fluid: { cls: 'bg-rose-50 text-rose-700 border-rose-200', label: '▭ Full-Width' },
                        };
                        const b = badges[sp.ad_format] || badges.horizontal;
                        return (
                          <span className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[10px] font-black uppercase tracking-wider ${b.cls}`}>
                            {b.label}
                          </span>
                        );
                      })()}
                    </td>

                    <td className="p-4">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(sp)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition border cursor-pointer ${
                          sp.is_active
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                        }`}
                      >
                        {sp.is_active ? <Eye size={13} /> : <EyeOff size={13} />}
                        {sp.is_active ? 'Active' : 'Inactive'}
                      </button>
                    </td>

                    <td className="p-4">
                      <div className="font-mono font-bold text-xs text-slate-800">
                        {sp.duration_seconds ?? 10}s
                        <span className="text-[10px] font-normal text-slate-400 ml-1">cycle</span>
                      </div>
                    </td>

                    <td className="p-4">
                      <div className="font-mono font-bold text-xs text-slate-800">
                        1:{sp.frequency ?? 1}
                        <span className="text-[10px] font-normal text-slate-400 ml-1">loads</span>
                      </div>
                    </td>

                    <td className="p-4 max-w-[180px] truncate">
                      {sp.target_url ? (
                        <a
                          href={sp.target_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline inline-flex items-center gap-1 text-xs font-semibold"
                        >
                          <span className="truncate max-w-[140px]">{sp.target_url}</span>
                          <ExternalLink size={12} className="shrink-0" />
                        </a>
                      ) : (
                        <span className="text-slate-300 text-xs">—</span>
                      )}
                    </td>

                    <td className="p-4 text-right">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(sp)}
                          className="p-2 bg-blue-50 text-blue-600 rounded-xl hover:bg-blue-100 cursor-pointer border border-blue-100 transition animate-all"
                          title="Edit sponsor"
                        >
                          <Edit2 size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSponsor(sp.id)}
                          className="p-2 bg-rose-50 text-rose-600 rounded-xl hover:bg-rose-100 cursor-pointer border border-rose-100 transition animate-all"
                          title="Delete sponsor"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
