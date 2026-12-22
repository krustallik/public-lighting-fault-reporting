import { Component, type ReactNode } from 'react';
import styles from './LightPointsMap.module.css';

interface Props {
  children: ReactNode;
  onFailure: () => void;
}

/** If the map cannot be drawn at all, the rest of the page keeps working and offers the list of lamps. */
export class MapRenderBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFailure();
  }

  render() {
    return this.state.failed ? <div className={styles.mapFailure} aria-hidden="true" /> : this.props.children;
  }
}
