import type { LobbyChange, MinigameLobby, PlayerId } from '../../shared/protocol.ts'

export function applyLobby(lobby: MinigameLobby, playerId: PlayerId, change: LobbyChange, seats: readonly string[] = []): boolean {
  const team = lobby.teams[playerId]
  const volunteering = lobby.volunteers.includes(playerId)
  const unvolunteer = () => { lobby.volunteers = lobby.volunteers.filter((id) => id !== playerId) }
  const clearStation = () => { if (lobby.stations) delete lobby.stations[playerId] }
  if (change.do === 'join') {
    if (change.team !== 'sun' && change.team !== 'moon') return false
    if (team === change.team) return false
    lobby.teams[playerId] = change.team
    unvolunteer()
    clearStation()
    return true
  }
  if (change.do === 'leave') {
    if (!team) return false
    delete lobby.teams[playerId]
    unvolunteer()
    clearStation()
    return true
  }
  if (change.do === 'volunteer') {
    if (!team || change.on === volunteering) return false
    if (change.on) lobby.volunteers.push(playerId)
    else unvolunteer()
    return true
  }
  if (change.do === 'station') {
    if (!team) return false
    const stations = lobby.stations ?? (lobby.stations = {})
    const current = stations[playerId] ?? null
    if (change.station === null) {
      if (current === null) return false
      delete stations[playerId]
      return true
    }
    if (!seats.includes(change.station) || current === change.station) return false
    stations[playerId] = change.station
    return true
  }
  if (change.do === 'ready') {
    const ready = lobby.ready ?? (lobby.ready = [])
    if (change.on === ready.includes(playerId)) return false
    lobby.ready = change.on ? [...ready, playerId] : ready.filter((id) => id !== playerId)
    return true
  }
  return false
}

