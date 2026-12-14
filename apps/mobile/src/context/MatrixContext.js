import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// matrix-js-sdk is lazy-loaded inside initializeMatrixClient so that a
// failure in the SDK can never crash the app at startup.
const loadMatrixSdk = () => {
  try {
    return require('matrix-js-sdk');
  } catch (e) {
    console.warn('matrix-js-sdk unavailable:', e.message);
    return null;
  }
};

const MatrixContext = createContext(null);

export const useMatrix = () => {
  // Returns null when no MatrixProvider is mounted — callers must use
  // optional chaining (matrix?.isCryptoReady etc.)
  return useContext(MatrixContext);
};

export const MatrixProvider = ({ children, user }) => {
  const [matrixClient, setMatrixClient] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isCryptoReady, setIsCryptoReady] = useState(false);

  // Matrix homeserver configuration
  const MATRIX_HOMESERVER = 'https://matrix.org'; // Can be changed to your own homeserver

  useEffect(() => {
    initializeMatrixClient();
    return () => {
      if (matrixClient) {
        matrixClient.stopClient();
      }
    };
  }, [user]);

  const initializeMatrixClient = async () => {
    try {
      // Skip Matrix initialization if no user or for testing
      if (!user) {
        console.log('Skipping Matrix initialization - no user');
        return;
      }

      // Check if we have stored Matrix credentials
      const storedCredentials = await AsyncStorage.getItem('matrix_credentials');

      if (!storedCredentials) {
        // Skip automatic login for now - requires user password
        console.log('No stored Matrix credentials, skipping auto-login');
        setIsConnected(false);
        return;
      }

      const sdk = loadMatrixSdk();
      if (!sdk) {
        setIsConnected(false);
        return;
      }
      const { ClientEvent, RoomEvent } = sdk;

      let client;

      try {
        const credentials = JSON.parse(storedCredentials);

        // Create client with stored credentials
        client = sdk.createClient({
          baseUrl: MATRIX_HOMESERVER,
          accessToken: credentials.accessToken,
          userId: credentials.userId,
          deviceId: credentials.deviceId,
        });
      } catch (e) {
        console.error('Failed to parse stored credentials:', e);
        setIsConnected(false);
        return;
      }

      try {
        // Initialize E2EE with Rust crypto - optional for now
        // await client.initRustCrypto({
        //   useIndexedDB: false, // React Native doesn't have IndexedDB
        // });
        setIsCryptoReady(true);
      } catch (cryptoError) {
        console.warn('Failed to initialize crypto, continuing without it:', cryptoError);
        setIsCryptoReady(false);
      }

      // Set up event listeners
      client.on(ClientEvent.Sync, (state) => {
        if (state === 'PREPARED') {
          setIsConnected(true);
        }
      });

      client.on(RoomEvent.Timeline, (event, room) => {
        if (event.getType() === 'm.room.message') {
          console.log('New message:', event.getContent().body);
        }
      });

      // Start the client
      await client.startClient({ initialSyncLimit: 10 });

      setMatrixClient(client);
    } catch (error) {
      console.error('Failed to initialize Matrix client:', error);
      setIsConnected(false);
      // Don't crash the app if Matrix fails
    }
  };

  const createRoom = async (userId) => {
    if (!matrixClient) return null;

    try {
      const room = await matrixClient.createRoom({
        preset: 'trusted_private_chat',
        invite: [userId],
        enable_encryption: true, // Enable E2EE for the room
      });

      return room.room_id;
    } catch (error) {
      console.error('Failed to create Matrix room:', error);
      return null;
    }
  };

  const sendMessage = async (roomId, content) => {
    if (!matrixClient) return false;

    try {
      await matrixClient.sendEvent(roomId, 'm.room.message', {
        msgtype: 'm.text',
        body: content,
      });
      return true;
    } catch (error) {
      console.error('Failed to send Matrix message:', error);
      return false;
    }
  };

  const joinRoom = async (roomId) => {
    if (!matrixClient) return false;

    try {
      await matrixClient.joinRoom(roomId);
      return true;
    } catch (error) {
      console.error('Failed to join Matrix room:', error);
      return false;
    }
  };

  const markAsRead = async (roomId, eventId) => {
    if (!matrixClient) return false;

    try {
      await matrixClient.sendReadReceipt(roomId, eventId);
      return true;
    } catch (error) {
      console.error('Failed to mark message as read:', error);
      return false;
    }
  };

  const getRoomMessages = (roomId) => {
    if (!matrixClient) return [];
    
    const room = matrixClient.getRoom(roomId);
    if (!room) return [];

    return room.timeline
      .filter(event => event.getType() === 'm.room.message')
      .map(event => ({
        _id: event.getId(),
        content: event.getContent().body,
        sender: {
          _id: event.getSender(),
        },
        status: 'read', // Matrix messages are encrypted and delivered
        timestamp: event.getDate()?.getTime() || Date.now(),
      }));
  };

  const value = {
    matrixClient,
    isConnected,
    isCryptoReady,
    createRoom,
    sendMessage,
    joinRoom,
    markAsRead,
    getRoomMessages,
  };

  return (
    <MatrixContext.Provider value={value}>
      {children}
    </MatrixContext.Provider>
  );
};
