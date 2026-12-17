import React, { useMemo, useState } from 'react';
import { ArrowRight, Bus, Clock, MapPin, Search, X } from 'lucide-react';
import { filterRoutes } from '../lib/cbpms-logic';
import type { RouteRecord } from '../types/cbpms';
import { StatusText } from './StatusText';

interface RoutesExplorerProps {
  routes: RouteRecord[];
  loading: boolean;
  onApplyRoute: (routeId: string) => void;
}

export function RoutesExplorer({ routes, loading, onApplyRoute }: RoutesExplorerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRoute, setSelectedRoute] = useState<RouteRecord | null>(null);

  const filtered = useMemo(
    () => filterRoutes(routes, searchQuery, 'all', true),
    [routes, searchQuery],
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#AAB4CC]/15 pb-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Active Bus Routes & Stop Timetables
          </h1>
          <p className="text-sm text-[#AAB4CC]">
            All routes terminate at Oriental University Campus. Search by route name, bus number, or Indore boarding stop.
          </p>
        </div>
        <p className="font-mono-tabular text-xs text-[#AAB4CC]">
          Showing {filtered.length} active {filtered.length === 1 ? 'route' : 'routes'}
        </p>
      </div>

      {/* Search Toolbar */}
      <div className="relative">
        <label htmlFor="route-search" className="sr-only">
          Search routes, bus numbers, or stops
        </label>
        <Search className="w-4 h-4 text-[#AAB4CC] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          id="route-search"
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by route name, bus number (e.g. OU-BUS-01), or stop (e.g. Bhawarkua)..."
          className="w-full rounded-lg bg-[#10162B] border border-[#AAB4CC]/20 pl-10 pr-4 py-2.5 text-sm text-white placeholder-[#AAB4CC]/55 focus:border-[#00E5FF]"
        />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2, 3, 4].map((skeleton) => (
            <div
              key={skeleton}
              className="h-48 rounded-xl bg-[#10162B] border border-[#AAB4CC]/10 animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-10 text-center space-y-3">
          <Bus className="w-10 h-10 text-[#AAB4CC] mx-auto" />
          <h2 className="font-display text-lg font-semibold text-white">No Matching Bus Routes</h2>
          <p className="text-sm text-[#AAB4CC]">
            No active routes matched "{searchQuery}". Clear your search filter to view all campus corridors.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
            }}
            className="px-4 py-2 rounded-lg border border-[#00E5FF]/40 text-sm font-medium text-[#00E5FF] hover:bg-[#00E5FF]/10 transition-colors"
          >
            Reset Search
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filtered.map((route) => {
            const firstStop = route.stops[0];
            const lastStop = route.stops[route.stops.length - 1];
            return (
              <article
                key={route.id}
                className="bg-[#10162B] border border-[#AAB4CC]/15 rounded-xl p-6 flex flex-col justify-between space-y-5 hover:border-[#00E5FF]/40 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p className="font-mono-tabular text-xs text-[#00E5FF]">
                        {route.busNumber} · {route.stops.length} Stops
                      </p>
                      <h2 className="font-display text-lg font-semibold text-white">
                        {route.routeName}
                      </h2>
                    </div>
                    <StatusText status={route.status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#AAB4CC]">
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#3B82F6]" />
                      {route.startLocation} to {route.destination}
                    </span>
                    {firstStop && lastStop && (
                      <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                        <Clock className="w-3.5 h-3.5 text-[#8B5CF6]" />
                        {firstStop.departureTime} – {lastStop.arrivalTime}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#AAB4CC] leading-relaxed">
                    Stops: {route.stops.map((s) => s.stopName).join(' · ')}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#AAB4CC]/10">
                  <button
                    type="button"
                    onClick={() => setSelectedRoute(route)}
                    className="text-xs font-medium text-[#AAB4CC] hover:text-white transition-colors whitespace-nowrap"
                  >
                    View Stop Schedule
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyRoute(route.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-xs font-semibold hover:bg-[#38EDFF] transition-colors whitespace-nowrap"
                  >
                    <span>Apply for Route</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Route Details Modal */}
      {selectedRoute && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="route-detail-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="bg-[#10162B] border border-[#AAB4CC]/20 rounded-xl max-w-xl w-full p-6 space-y-5 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono-tabular text-xs text-[#00E5FF]">
                  {selectedRoute.busNumber}
                </p>
                <h2 id="route-detail-title" className="font-display text-xl font-bold text-white mt-0.5">
                  {selectedRoute.routeName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRoute(null)}
                aria-label="Close route details"
                className="text-[#AAB4CC] hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-x-auto border border-[#AAB4CC]/15 rounded-lg">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#151D35] text-xs text-[#AAB4CC]">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Order</th>
                    <th className="py-2.5 px-3 font-medium">Stop Name</th>
                    <th className="py-2.5 px-3 font-medium text-right">Arrival</th>
                    <th className="py-2.5 px-3 font-medium text-right">Departure</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#AAB4CC]/10">
                  {selectedRoute.stops.map((stop) => (
                    <tr key={`${stop.stopOrder}-${stop.stopName}`}>
                      <td className="py-2.5 px-3 font-mono-tabular text-[#AAB4CC]">
                        {String(stop.stopOrder).padStart(2, '0')}
                      </td>
                      <td className="py-2.5 px-3 text-white font-medium">{stop.stopName}</td>
                      <td className="py-2.5 px-3 font-mono-tabular text-right text-[#AAB4CC]">
                        {stop.arrivalTime}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-right text-[#00E5FF]">
                        {stop.departureTime}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setSelectedRoute(null)}
                className="px-4 py-2 rounded-lg border border-[#AAB4CC]/25 text-sm text-[#AAB4CC] hover:text-white transition-colors"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = selectedRoute.id;
                  setSelectedRoute(null);
                  onApplyRoute(id);
                }}
                className="px-4 py-2 rounded-lg bg-[#00E5FF] text-[#080B18] text-sm font-semibold hover:bg-[#38EDFF] transition-colors"
              >
                Apply for This Route
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
