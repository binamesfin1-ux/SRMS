import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { WS_URL } from '../api';

const CallContext = createContext(null);
export const useCall = () => useContext(CallContext);

const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

// Live audio/video 1:1 call system. Signaling is relayed through the school's
// WebSocket; media is peer-to-peer (WebRTC).
export default function CallSystem({ children }) {
  const wsRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const myIdRef = useRef(null);
  const myTypeRef = useRef('student');
  const callIdRef = useRef(null);
  const [callState, setCallState] = useState('idle'); // idle | outgoing | incoming | active
  const [caller, setCaller] = useState(null);
  const [callTarget, setCallTarget] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [callMembers, setCallMembers] = useState([]);

  const send = useCallback((payload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const fetchMembers = useCallback(() => {
    return fetch(`${location.origin.replace('5173', '8080')}/api/discussion/members`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
    }).then(r => r.json()).then(d => setCallMembers(d.members || [])).catch(() => {});
  }, []);

  const cleanup = useCallback(() => {
    if (pcRef.current) { pcRef.current.close(); pcRef.current = null; }
    if (localStreamRef.current) { localStreamRef.current.getTracks().forEach(t => t.stop()); localStreamRef.current = null; }
    setLocalStream(null);
    setRemoteStream(null);
    setCallState('idle');
    setCaller(null);
    setCallTarget(null);
    callIdRef.current = null;
  }, []);

  const endCall = useCallback((sendEnd = true) => {
    if (sendEnd && callIdRef.current) {
      send({ type: 'call_end', callId: callIdRef.current, to: callTarget, from: myIdRef.current });
    }
    cleanup();
  }, [send, callTarget, cleanup]);

  const toggleVideo = () => {
    const state = !videoEnabled;
    setVideoEnabled(state);
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach(t => { t.enabled = state; });
    }
  };
  const toggleMic = () => {
    const state = !micEnabled;
    setMicEnabled(state);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach(t => { t.enabled = state; });
    }
  };

  const createPeer = useCallback((_isInitiator) => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    if (localStreamRef.current) localStreamRef.current.getTracks().forEach(t => pc.addTrack(t, localStreamRef.current));
    pc.onicecandidate = (ev) => {
      if (ev.candidate && callIdRef.current) {
        send({ type: 'call_ice', callId: callIdRef.current, candidate: ev.candidate, to: callTarget, from: myIdRef.current });
      }
    };
    pc.ontrack = (ev) => {
      if (ev.streams && ev.streams[0]) setRemoteStream(ev.streams[0]);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        endCall(false);
      }
    };
    pcRef.current = pc;
    return pc;
  }, [send, callTarget, endCall]);

  const startOutgoing = useCallback(async (member) => {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localStreamRef.current = stream;
    setLocalStream(stream);
    setCallTarget(member);
    setCallState('outgoing');
    const callId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    callIdRef.current = callId;

    const pc = createPeer(true);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    send({
      type: 'call_offer', callId, to: { userType: member.userType, userId: member.userId },
      offer, callerName: member.callerName || ''
    });
  }, [createPeer, send]);

  const connectWS = useCallback(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    const ws = new WebSocket(`${WS_URL}?token=${token}&portal=student`);
    wsRef.current = ws;
    ws.onopen = () => { fetchMembers(); };
    ws.onmessage = (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch  { return; }
      handleCallMessage(data);
    };
    ws.onclose = () => { if (callState === 'active') endCall(false); };
  });

  const handleCallMessage = (data) => {
    switch (data.type) {
      case 'call_offer': {
        const member = { userType: data.callerType, userId: data.caller, name: data.callerName || data.caller };
        callIdRef.current = data.callId;
        setCaller(member);
        setCallTarget(member);
        myIdRef.current = data.caller; // placeholder; set correctly at connect
        setCallState('incoming');
        break;
      }
      case 'call_answer':
        if (data.from && pcRef.current && signalingTargetMatches(data.from)) {
          pcRef.current.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
          setCallState('active');
        }
        break;
      case 'call_ice':
        if (pcRef.current && data.candidate) {
          pcRef.current.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => {});
        }
        break;
      case 'call_end':
        if (callIdRef.current && (!data.callId || data.callId === callIdRef.current)) endCall(false);
        break;
      case 'call_decline':
        if (callIdRef.current && data.callId === callIdRef.current) {
          window.alert(`${caller?.name || 'The other person'} declined the call.`);
          cleanup();
        }
        break;
      default:
        break;
    }
  };

  const signalingTargetMatches = (from) => {
    const target = callTarget;
    return !target || from === target.userId;
  };

  const acceptCall = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localStreamRef.current = stream;
    setLocalStream(stream);
    const callerInfo = caller;
    setCallTarget(callerInfo);
    const pc = createPeer(false);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    send({
      type: 'call_answer', callId: callIdRef.current,
      to: { userType: callerInfo.userType, userId: callerInfo.userId }, answer, from: myIdRef.current
    });
    setCallState('active');
  };

  const declineCall = () => {
    if (callIdRef.current && caller) {
      send({ type: 'call_decline', callId: callIdRef.current, to: { userType: caller.userType, userId: caller.userId }, from: myIdRef.current });
    }
    cleanup();
  };

  // Set own identity (student_id or admin_id) for signaling.
  useEffect(() => {
    // Identity comes from the session; we store it in localStorage token via /auth/me on app mount.
    const raw = sessionStorage.getItem('ws_identity');
    if (raw) {
      const id = JSON.parse(raw);
      myIdRef.current = id.userId;
      myTypeRef.current = id.userType;
    }
  }, []);

  const setIdentity = (userId, userType) => {
    myIdRef.current = userId;
    myTypeRef.current = userType;
    sessionStorage.setItem('ws_identity', JSON.stringify({ userId, userType }));
  };

  useEffect(() => {
    connectWS();
    return () => { if (wsRef.current) wsRef.current.close(); };
  }, []);

  const value = {
    callState, caller, callTarget, localStream, remoteStream,
    videoEnabled, micEnabled, callMembers,
    startOutgoing, acceptCall, declineCall, endCall, toggleVideo, toggleMic, setIdentity
  };

  return (
    <CallContext.Provider value={value}>
      {children}

      {callState === 'incoming' && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(0,0,0,.7)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="glass" style={{ padding: 28, borderRadius: 16, textAlign: 'center', minWidth: 300 }}>
            <div style={{ fontSize: 40, marginBottom: 10 }}>📞</div>
            <h3 style={{ fontFamily: 'Outfit', marginBottom: 4 }}>Incoming Call</h3>
            <p style={{ color: 'var(--text-muted)', marginBottom: 20 }}>{caller?.name} is calling you…</p>
            <div className="flex gap-3" style={{ justifyContent: 'center' }}>
              <button className="btn btn-danger" onClick={declineCall}>Decline</button>
              <button className="btn btn-success" onClick={acceptCall}>Accept</button>
            </div>
          </div>
        </div>
      )}

      {(callState === 'outgoing' || callState === 'active') && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 2000, background: '#0b0f1e', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            {localStream && (
              <video autoPlay muted playsInline ref={v => { if (v && !v.srcObject) v.srcObject = localStream; }}
                style={{ width: 320, height: 240, background: '#000', borderRadius: 12, objectFit: 'cover' }} />
            )}
            {remoteStream ? (
              <video autoPlay playsInline ref={v => { if (v && !v.srcObject) v.srcObject = remoteStream; }}
                style={{ width: 320, height: 240, background: '#000', borderRadius: 12, objectFit: 'cover' }} />
            ) : (
              <div style={{ width: 320, height: 240, background: '#111', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 40 }}>👤</div>
                <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                  {callState === 'outgoing' ? 'Ringing…' : 'Connecting…'}
                </p>
              </div>
            )}
          </div>
          <div style={{ marginTop: 20 }}>
            <strong>{callTarget?.name || 'Call'}</strong>
            <div style={{ color: 'var(--text-muted)', fontSize: 12, textAlign: 'center', marginTop: 4 }}>
              {callState === 'outgoing' ? 'Ringing…' : 'In call'}
            </div>
          </div>
          <div className="flex gap-3" style={{ marginTop: 18 }}>
            <button className="btn btn-ghost" onClick={toggleMic} title="Toggle microphone">
              {micEnabled ? '🎤 On' : '🔇 Off'}
            </button>
            <button className="btn btn-ghost" onClick={toggleVideo} title="Toggle camera">
              {videoEnabled ? '📷 On' : '🚫 Off'}
            </button>
            <button className="btn btn-danger" onClick={() => endCall()}>End Call</button>
          </div>
        </div>
      )}
    </CallContext.Provider>
  );
}
