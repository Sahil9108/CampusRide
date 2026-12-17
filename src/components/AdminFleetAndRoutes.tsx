import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { saveBus, saveRoute } from '../services/firestore-service';
import type {
  BusRecord,
  BusStatus,
  BusStopItem,
  RouteRecord,
  RouteStatus,
  UserAccount,
} from '../types/cbpms';
import { StatusText } from './StatusText';

export function AdminBusesView({
  account,
  buses,
  onRefreshAll,
  onNotify,
}: {
  account: UserAccount;
  buses: BusRecord[];
  onRefreshAll: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busNumber, setBusNumber] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [capacity, setCapacity] = useState(48);
  const [driverName, setDriverName] = useState('');
  const [status, setStatus] = useState<BusStatus>('ACTIVE');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = buses.filter((b) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      b.busNumber.toLowerCase().includes(q) ||
      b.registrationNumber.toLowerCase().includes(q) ||
      b.driverName.toLowerCase().includes(q)
    );
  });

  function startEdit(bus: BusRecord) {
    setEditingId(bus.id);
    setBusNumber(bus.busNumber);
    setRegistrationNumber(bus.registrationNumber);
    setCapacity(bus.capacity);
    setDriverName(bus.driverName);
    setStatus(bus.status);
  }

  function resetForm() {
    setEditingId(null);
    setBusNumber('');
    setRegistrationNumber('');
    setCapacity(48);
    setDriverName('');
    setStatus('ACTIVE');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!busNumber.trim() || !registrationNumber.trim() || !driverName.trim()) {
      onNotify('error', 'Bus number, registration number, and driver name are required.');
      return;
    }
    setSaving(true);
    try {
      await saveBus(
        { busNumber, registrationNumber, capacity, driverName, status },
        account.uid,
        account.email,
        editingId ?? undefined,
      );
      onNotify('success', editingId ? 'Bus updated.' : 'New bus added to fleet.');
      resetForm();
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save bus.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h1 className="font-display text-2xl font-bold text-white">Manage Buses</h1>
        <p className="text-sm text-[#AAB4CC] mt-1">
          Maintain university shuttle fleet numbers, registration plates, seating capacities, and availability.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-4"
      >
        <h2 className="font-display text-base font-semibold text-white">
          {editingId ? 'Edit Bus Record' : 'Register New Bus'}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label htmlFor="bus-no" className="block text-xs text-[#AAB4CC] mb-1">
              Bus Number
            </label>
            <input
              id="bus-no"
              type="text"
              value={busNumber}
              onChange={(e) => setBusNumber(e.target.value)}
              placeholder="OU-BUS-06"
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="bus-reg" className="block text-xs text-[#AAB4CC] mb-1">
              Registration No.
            </label>
            <input
              id="bus-reg"
              type="text"
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              placeholder="MP-09-FA-4106"
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white uppercase"
            />
          </div>
          <div>
            <label htmlFor="bus-cap" className="block text-xs text-[#AAB4CC] mb-1">
              Capacity
            </label>
            <input
              id="bus-cap"
              type="number"
              min={10}
              max={100}
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm font-mono-tabular text-white"
            />
          </div>
          <div>
            <label htmlFor="bus-driver" className="block text-xs text-[#AAB4CC] mb-1">
              Driver Name
            </label>
            <input
              id="bus-driver"
              type="text"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Driver Full Name"
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="bus-status" className="block text-xs text-[#AAB4CC] mb-1">
              Status
            </label>
            <select
              id="bus-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as BusStatus)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            >
              <option value="ACTIVE">Active</option>
              <option value="MAINTENANCE">Maintenance</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>
        </div>
        <div className="flex justify-end gap-3">
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-lg border border-[#AAB4CC]/25 text-xs text-[#AAB4CC] hover:text-white"
            >
              Cancel Edit
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : editingId ? 'Update Bus' : 'Add Bus'}</span>
          </button>
        </div>
      </form>

      <div className="space-y-3">
        <input
          type="text"
          aria-label="Search buses"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search fleet by bus number, registration, or driver..."
          className="w-full max-w-md rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 px-3.5 py-2 text-sm text-white"
        />

        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
              <tr>
                <th className="py-3 px-4 font-medium">Bus Number</th>
                <th className="py-3 px-4 font-medium">Registration</th>
                <th className="py-3 px-4 font-medium text-right">Capacity</th>
                <th className="py-3 px-4 font-medium">Driver</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#AAB4CC]/10">
              {filtered.map((bus) => (
                <tr key={bus.id}>
                  <td className="py-3 px-4 font-mono-tabular text-[#00E5FF]">{bus.busNumber}</td>
                  <td className="py-3 px-4 font-mono-tabular text-white">{bus.registrationNumber}</td>
                  <td className="py-3 px-4 font-mono-tabular text-right text-[#AAB4CC]">
                    {bus.capacity}
                  </td>
                  <td className="py-3 px-4 text-white">{bus.driverName}</td>
                  <td className="py-3 px-4">
                    <StatusText status={bus.status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => startEdit(bus)}
                      className="text-xs text-[#00E5FF] hover:underline"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminRoutesView({
  account,
  buses,
  routes,
  onRefreshAll,
  onNotify,
}: {
  account: UserAccount;
  buses: BusRecord[];
  routes: RouteRecord[];
  onRefreshAll: () => Promise<void>;
  onNotify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [routeName, setRouteName] = useState('');
  const [busId, setBusId] = useState(buses[0]?.id ?? '');
  const [startLocation, setStartLocation] = useState('');
  const [status, setStatus] = useState<RouteStatus>('ACTIVE');
  const [stops, setStops] = useState<BusStopItem[]>([
    { stopOrder: 1, stopName: '', arrivalTime: '07:20', departureTime: '07:25' },
    { stopOrder: 2, stopName: 'Oriental University Campus', arrivalTime: '08:30', departureTime: '08:30' },
  ]);
  const [saving, setSaving] = useState(false);

  function startEdit(route: RouteRecord) {
    setEditingId(route.id);
    setRouteName(route.routeName);
    setBusId(route.busId);
    setStartLocation(route.startLocation);
    setStatus(route.status);
    setStops(route.stops.map((s) => ({ ...s })));
  }

  function resetForm() {
    setEditingId(null);
    setRouteName('');
    setBusId(buses[0]?.id ?? '');
    setStartLocation('');
    setStatus('ACTIVE');
    setStops([
      { stopOrder: 1, stopName: '', arrivalTime: '07:20', departureTime: '07:25' },
      { stopOrder: 2, stopName: 'Oriental University Campus', arrivalTime: '08:30', departureTime: '08:30' },
    ]);
  }

  function addStop() {
    if (stops.length >= 20) {
      onNotify('error', 'Maximum 20 stops per route.');
      return;
    }
    setStops((prev) => [
      ...prev,
      { stopOrder: prev.length + 1, stopName: '', arrivalTime: '08:00', departureTime: '08:02' },
    ]);
  }

  function moveStop(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= stops.length) return;
    const next = [...stops];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setStops(next.map((s, idx) => ({ ...s, stopOrder: idx + 1 })));
  }

  function removeStop(index: number) {
    if (stops.length <= 2) {
      onNotify('error', 'A route requires at least 2 stops.');
      return;
    }
    const next = stops.filter((_, i) => i !== index).map((s, idx) => ({ ...s, stopOrder: idx + 1 }));
    setStops(next);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const chosenBus = buses.find((b) => b.id === busId) ?? buses[0];
    if (!chosenBus) {
      onNotify('error', 'Add a bus first before creating a route.');
      return;
    }
    if (!routeName.trim() || !startLocation.trim()) {
      onNotify('error', 'Route name and start location are required.');
      return;
    }
    if (stops.some((s) => !s.stopName.trim())) {
      onNotify('error', 'Every stop row must have a stop name.');
      return;
    }
    setSaving(true);
    try {
      await saveRoute(
        {
          routeName,
          busId: chosenBus.id,
          busNumber: chosenBus.busNumber,
          startLocation,
          destination: 'Oriental University Campus',
          status,
          stops: stops.map((s, idx) => ({ ...s, stopOrder: idx + 1, stopName: s.stopName.trim() })),
        },
        account.uid,
        account.email,
        editingId ?? undefined,
      );
      onNotify('success', editingId ? 'Route updated.' : 'New bus route created.');
      resetForm();
      await onRefreshAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save route.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#AAB4CC]/15 pb-4">
        <h1 className="font-display text-2xl font-bold text-white">Manage Routes & Stops</h1>
        <p className="text-sm text-[#AAB4CC] mt-1">
          Configure city corridors, assign fleet buses, and reorder stop timetables.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 space-y-5"
      >
        <h2 className="font-display text-base font-semibold text-white">
          {editingId ? 'Edit Route & Stops' : 'Create Bus Route'}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
          <div className="lg:col-span-2">
            <label htmlFor="route-name" className="block text-xs text-[#AAB4CC] mb-1">
              Route Name
            </label>
            <input
              id="route-name"
              type="text"
              value={routeName}
              onChange={(e) => setRouteName(e.target.value)}
              placeholder="Vijay Nagar Express → Oriental University"
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="route-bus" className="block text-xs text-[#AAB4CC] mb-1">
              Assigned Bus
            </label>
            <select
              id="route-bus"
              value={busId}
              onChange={(e) => setBusId(e.target.value)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            >
              {buses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.busNumber} ({b.capacity} seats)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="route-start" className="block text-xs text-[#AAB4CC] mb-1">
              Starting Point
            </label>
            <input
              id="route-start"
              type="text"
              value={startLocation}
              onChange={(e) => setStartLocation(e.target.value)}
              placeholder="Vijay Nagar Square"
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <span className="block text-xs text-[#AAB4CC] mb-1">Destination</span>
            <div className="w-full rounded-lg bg-[#080B18]/70 border border-[#AAB4CC]/15 px-3 py-2 text-sm text-white">
              Oriental University Campus
            </div>
          </div>
          <div>
            <label htmlFor="route-status" className="block text-xs text-[#AAB4CC] mb-1">
              Status
            </label>
            <select
              id="route-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as RouteStatus)}
              className="w-full rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-3 py-2 text-sm text-white"
            >
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>
        </div>

        {/* Ordered Stops */}
        <div className="space-y-3 border-t border-[#AAB4CC]/10 pt-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#AAB4CC]">Ordered Route Stops ({stops.length})</p>
            <button
              type="button"
              onClick={addStop}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#00E5FF] hover:underline"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Stop</span>
            </button>
          </div>

          <div className="space-y-2">
            {stops.map((stop, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <span className="col-span-1 font-mono-tabular text-xs text-[#AAB4CC]">
                  #{idx + 1}
                </span>
                <input
                  type="text"
                  aria-label={`Stop ${idx + 1} name`}
                  value={stop.stopName}
                  onChange={(e) =>
                    setStops((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, stopName: e.target.value } : s)),
                    )
                  }
                  placeholder="Stop name"
                  className="col-span-5 rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  aria-label={`Stop ${idx + 1} arrival`}
                  value={stop.arrivalTime}
                  onChange={(e) =>
                    setStops((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, arrivalTime: e.target.value } : s)),
                    )
                  }
                  placeholder="07:30"
                  className="col-span-2 rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-2.5 py-1.5 text-xs font-mono-tabular text-white"
                />
                <input
                  type="text"
                  aria-label={`Stop ${idx + 1} departure`}
                  value={stop.departureTime}
                  onChange={(e) =>
                    setStops((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, departureTime: e.target.value } : s)),
                    )
                  }
                  placeholder="07:33"
                  className="col-span-2 rounded-lg bg-[#080B18] border border-[#AAB4CC]/20 px-2.5 py-1.5 text-xs font-mono-tabular text-white"
                />
                <div className="col-span-2 flex items-center justify-end gap-1">
                  <button
                    type="button"
                    aria-label={`Move stop ${idx + 1} up`}
                    onClick={() => moveStop(idx, -1)}
                    className="p-1 text-[#AAB4CC] hover:text-white"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move stop ${idx + 1} down`}
                    onClick={() => moveStop(idx, 1)}
                    className="p-1 text-[#AAB4CC] hover:text-white"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove stop ${idx + 1}`}
                    onClick={() => removeStop(idx)}
                    className="p-1 text-[#EF4444] hover:text-[#DC2626]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3">
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-lg border border-[#AAB4CC]/25 text-xs text-[#AAB4CC] hover:text-white"
            >
              Cancel Edit
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] disabled:opacity-60"
          >
            {saving ? 'Saving...' : editingId ? 'Update Route' : 'Save Route'}
          </button>
        </div>
      </form>

      <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#AAB4CC]/15 text-xs text-[#AAB4CC]">
            <tr>
              <th className="py-3 px-4 font-medium">Bus</th>
              <th className="py-3 px-4 font-medium">Route Name</th>
              <th className="py-3 px-4 font-medium text-right">Stops</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#AAB4CC]/10">
            {routes.map((route) => (
              <tr key={route.id}>
                <td className="py-3 px-4 font-mono-tabular text-[#00E5FF]">{route.busNumber}</td>
                <td className="py-3 px-4 text-white">{route.routeName}</td>
                <td className="py-3 px-4 font-mono-tabular text-right text-[#AAB4CC]">
                  {route.stops.length}
                </td>
                <td className="py-3 px-4">
                  <StatusText status={route.status} />
                </td>
                <td className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => startEdit(route)}
                    className="text-xs text-[#00E5FF] hover:underline"
                  >
                    Edit Stops
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
